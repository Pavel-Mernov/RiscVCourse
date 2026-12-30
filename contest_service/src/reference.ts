import { isDeepStrictEqual } from 'node:util'
import { languages, type CodeData, type Language, type Task, type Test } from './models/task'

// Only persisted documents carry the cache. Never trust outputs from a client.
export type StoredCode = CodeData & { expected_outputs?: string[] }

export class ReferenceError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
}

function validOutputs(tests: string[], outputs: unknown): outputs is string[] {
  return Array.isArray(outputs) && outputs.length === tests.length &&
    outputs.every(output => typeof output === 'string')
}

function isTest(value: unknown): value is Test {
  if (!value || typeof value !== 'object') return false
  const pair = value as Partial<Test>
  return (pair.input === undefined || typeof pair.input === 'string') && typeof pair.output === 'string'
}

export function isPairs(tests: unknown): tests is Test[] {
  return Array.isArray(tests) && tests.every(isTest)
}

export function cachedTests(data: StoredCode): Test[] {
  const { tests, expected_outputs } = data ?? {}
  if (isPairs(tests)) return tests
  if (!Array.isArray(tests) || !tests.every(input => typeof input === 'string') ||
      !validOutputs(tests, expected_outputs)) return []
  return tests.map((input, i) => ({ input, output: expected_outputs[i]! }))
}

export function forEditor(task: Task) {
  if (task.answer_type !== 'code') return task
  const { expected_outputs, ...data } = task.task_data as StoredCode
  return { ...task, task_data: data }
}

const supported = (value: unknown): value is Language => languages.includes(value as Language)

type CodeInput = Omit<StoredCode, 'tests' | 'solutions'> & {
  tests_shown?: number
  tests?: string[] | Test[]
  solutions?: NonNullable<CodeData['solutions']>
}

export async function prepareCode(data: CodeInput, previous?: StoredCode): Promise<StoredCode> {
  if (!data || !Array.isArray(data.tests) || !data.tests.length)
    throw new ReferenceError('Добавьте хотя бы один проверочный тест.')
  const { tests, solutions, previewTests = [], expected_outputs: _cache, tests_shown: _oldCount, ...fields } = data
  const { time_limit_ms } = fields
  if (!isPairs(previewTests))
    throw new ReferenceError('У каждого примера должен быть строковый ответ.')
  const clean = { ...fields, previewTests }
  if (data.languages !== undefined && (!Array.isArray(data.languages) || !data.languages.every(supported)))
    throw new ReferenceError('Неизвестный язык программирования.')
  if (time_limit_ms !== undefined && (!Number.isInteger(time_limit_ms) || time_limit_ms < 1 || time_limit_ms > 60000))
    throw new ReferenceError('Лимит времени должен быть от 1 до 60000 мс.')

  if (isPairs(tests)) {
    if (!previous?.tests?.length || !isPairs(previous.tests))
      throw new ReferenceError('Для новой задачи нужны входные строки и эталонное решение. Готовые ответы доступны только для старых задач.')
    if (solutions !== undefined)
      throw new ReferenceError('Выберите готовые ответы или эталонное решение.')
    return { ...clean, tests }
  }
  if (!tests.every(input => typeof input === 'string'))
    throw new ReferenceError('Используйте один формат для всех проверочных тестов.')
  if (data.languages?.length && Object.keys(solutions ?? {}).some(key => !data.languages?.includes(key as Language)))
    throw new ReferenceError('Выберите эталон на одном из разрешённых для задачи языков.')

  if (!solutions || typeof solutions !== 'object' || Array.isArray(solutions) ||
      !Object.keys(solutions).length || Object.entries(solutions).some(([key, code]) =>
        !supported(key) || typeof code !== 'string' || !code.trim()))
    throw new ReferenceError('Добавьте эталонное решение на поддерживаемом языке.')

  const prepared = { ...clean, tests, solutions }
  if (previous && isDeepStrictEqual(tests, previous.tests) && isDeepStrictEqual(solutions, previous.solutions) &&
      time_limit_ms === previous.time_limit_ms && data.memory_limit_kb === previous.memory_limit_kb &&
      validOutputs(tests, previous.expected_outputs))
    return { ...prepared, expected_outputs: previous.expected_outputs }

  const token = process.env.INTERNAL_SERVICE_TOKEN
  if (!token) throw new ReferenceError('Не настроен доступ к сервису проверки.', 503)
  const url = new URL('/internal/reference', process.env.CHECK_SERVICE_URL || 'http://check-service:3006')
  try {
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90000),
      headers: { 'Content-Type': 'application/json', 'X-Internal-Token': token },
      body: JSON.stringify({ tests, solutions, time_limit_ms }),
    })
    const result = await response.json()
    if (!response.ok && [422, 502, 504].includes(response.status) && typeof result?.error === 'string')
      throw new ReferenceError(result.error, response.status)
    if (!response.ok || !validOutputs(tests, result?.expected_outputs))
      throw new ReferenceError('Сервис проверки не вернул ответы на все тесты.', 502)
    return { ...prepared, expected_outputs: result.expected_outputs }
  } catch (error) {
    if (error instanceof ReferenceError) throw error
    if ((error as Error).name === 'TimeoutError') throw new ReferenceError('Время проверки эталона истекло.', 504)
    throw new ReferenceError('Сервис проверки эталона недоступен.', 502)
  }
}
