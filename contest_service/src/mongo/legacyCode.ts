import type { Collection } from 'mongodb'
import type { Task, Test } from '../models/task'
import { isInputList, type StoredCode } from '../reference'

// Only migration readers accept documents from previous versions.
type RawCode = Omit<StoredCode, 'tests'> & { tests?: unknown; tests_shown?: number }
type CachedCode = StoredCode & { tests: string[]; expected_outputs: string[] }
export type MigrationTask = Omit<Extract<Task, { answer_type: 'code' }>, 'task_data'> & { task_data: RawCode }

function readPair(value: unknown): Test | null {
  if (!value || typeof value !== 'object') return null
  const input = 'input' in value ? value.input ?? '' : ''
  const output = 'output' in value ? value.output : 'expected_output' in value ? value.expected_output : undefined
  if ('output' in value && 'expected_output' in value && value.expected_output !== output) return null
  return typeof input === 'string' && typeof output === 'string' ? { input, output } : null
}

export function convertLegacyCode(data: RawCode): CachedCode | null {
  if (!Array.isArray(data?.tests) || !data.tests.length) return null
  const { tests, tests_shown, expected_outputs, ...fields } = data
  if (tests_shown !== undefined && (!Number.isSafeInteger(tests_shown) || tests_shown < 0)) return null
  if (isInputList(tests)) {
    if (!isInputList(expected_outputs) || expected_outputs.length !== tests.length) return null
    if (tests_shown !== undefined)
      fields.previewTests ??= tests.slice(0, tests_shown).map((input, i) => ({ input, output: expected_outputs[i]! }))
    return { ...fields, tests, expected_outputs }
  }
  const pairs: Test[] = []
  for (const value of tests) {
    const pair = readPair(value)
    if (!pair) return null
    pairs.push(pair)
  }
  const outputs = pairs.map(pair => pair.output)
  if (expected_outputs !== undefined && (!Array.isArray(expected_outputs) || expected_outputs.length !== outputs.length ||
      expected_outputs.some((output, i) => output !== outputs[i]))) return null
  // Only the oldest expected_output format used three public examples by default.
  const shown = tests_shown ?? (tests.every(value => 'expected_output' in value) ? 3 : 0)
  fields.previewTests ??= pairs.slice(0, shown)
  return { ...fields, tests: pairs.map(pair => pair.input ?? ''), expected_outputs: outputs }
}

export async function migrateCodeTests(tasks: Collection<Task>) {
  const cursor = tasks.find({ answer_type: 'code', $or: [
    { 'task_data.tests.0': { $type: 'object' } },
    { 'task_data.tests_shown': { $exists: true } },
  ] })
  for await (const task of cursor) {
    if (task.answer_type !== 'code') continue
    const converted = convertLegacyCode(task.task_data)
    if (!converted) {
      console.warn('Не удалось преобразовать тесты задачи', task.id)
      continue
    }
    const result = await tasks.updateOne(
      { _id: task._id, answer_type: 'code', task_data: task.task_data },
      { $set: { task_data: converted } },
    )
    if (!result.matchedCount) console.warn('Задача изменилась во время миграции', task.id)
  }
}
