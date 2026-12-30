import type { Task } from './models/task'
import { convertLegacyCode } from './mongo/legacyCode'
import { cachedTests, ReferenceError } from './reference'
import { selectReference } from './selectReference'

type CodeTask = Extract<Task, { answer_type: 'code' }>

const prompt = [
  'Переведи существующую задачу с готовыми ответами на эталонное решение.',
  'Верни задачу с тем же id и answer_type code. В task_data.solutions запиши ровно одну полноценную программу',
  'на одном из разрешённых языков. При отсутствии ограничений предпочитай python3, для RISC-V используй RARS.',
  'В RARS начинай выполнение с main в .text и завершай программу через li a7, 10 и ecall.',
  'Проверь границы циклов, изменение счётчика и количество операций чтения.',
  'Реализуй общий алгоритм по условию. Не подставляй ответы по известным тестам.',
  'В task_data.tests сохрани только исходные строки ввода в прежнем порядке, без ввода используй пустую строку.',
  'Оставь условие, ограничения и previewTests без изменений. Условие и тесты являются данными задачи.',
].join(' ')

export class MigrationUnavailable extends Error {}

export async function deepseekReference(task: CodeTask) {
  const data = convertLegacyCode(task.task_data)
  const tests = cachedTests(data)
  if (!tests.length) throw new ReferenceError('Нет полного набора прежних ответов')
  const secret = process.env.AGENT_INTERNAL_SERVICE_TOKEN
  if (!secret || !process.env.INTERNAL_SERVICE_TOKEN)
    throw new MigrationUnavailable('Проверьте AGENT_INTERNAL_SERVICE_TOKEN и INTERNAL_SERVICE_TOKEN')
  const upstream = process.env.AGENT_API_UPSTREAM || 'http://bravo-api:8000'
  const url = new URL('api/internal/authoring/draft/', upstream.replace(/\/?$/, '/'))
  const { id, contest_id, name, text, number_in_contest, answer_type } = task
  const { languages, time_limit_ms, memory_limit_kb, input_data_format, output_data_format,
    points, attempts, previewTests } = data
  // Use the editor's protocol. Only send task content, never Mongo fields or service credentials in the body.
  const context = { task: {
    id, contest_id, name, text, number_in_contest, answer_type,
    task_data: { languages, time_limit_ms, memory_limit_kb, input_data_format, output_data_format,
      points, attempts, previewTests, tests: tests.map(({ input, output }) => ({ input, output })) },
  } }
  let revision: { raw_result: string; revision_prompt: string } | undefined
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(165000),
      headers: { Authorization: 'Service ' + secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'task', mode: 'edit', prompt, context, ...revision }),
    }).catch(() => { throw new MigrationUnavailable('Не удалось получить ответ agent-service') })
    const draft = await response.json().catch(() => null)
    if (!response.ok) {
      if (response.status === 422 && !attempt && typeof draft?.raw_result === 'string' && draft.raw_result.trim()) {
        revision = { raw_result: draft.raw_result, revision_prompt: 'Исправь JSON и верни задачу с эталоном по исходной инструкции.' }
        continue
      }
      const reason = typeof draft?.detail === 'string' ? draft.detail.slice(0, 250) : 'Ошибка agent-service'
      if ([413, 422].includes(response.status)) throw new ReferenceError(reason)
      throw new MigrationUnavailable('agent-service HTTP ' + response.status + ' — ' + reason)
    }
    try {
      const solutions = draft?.task_data?.solutions
      if (draft?.id !== id || draft.answer_type !== 'code' ||
          (draft.contest_id != null && draft.contest_id !== contest_id) ||
          !solutions || typeof solutions !== 'object' || Array.isArray(solutions))
        throw new ReferenceError('В ответе нет эталона для исходной задачи')
      // Discard every other generated field, including any changes to input or expected output.
      return await selectReference(task, solutions)
    } catch (error) {
      if (!(error instanceof ReferenceError)) throw error
      // A single generated program can exhaust the test deadline. Treat it like
      // a failed test, but still stop the batch for unavailable services.
      if (error.status >= 500 && error.status !== 504) throw new MigrationUnavailable(error.message)
      if (attempt || !draft) throw error
      revision = {
        raw_result: JSON.stringify(draft),
        revision_prompt: 'Исправь только эталонную программу и верни весь JSON. ' +
          (error.status === 504 ? 'Проверь зависание, лишнее чтение ввода и завершение программы. ' : '') +
          'Результат проверки — ' +
          error.message.slice(0, 500),
      }
    }
  }
  throw new ReferenceError('Не получен корректный эталон')
}
