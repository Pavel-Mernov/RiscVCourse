import type { Test } from '../models/task'
import { cachedTests, isPairs, type StoredCode } from '../reference'

function legacyPair(value: unknown): value is { input?: string | null; expected_output: string } {
  return !!value && typeof value === 'object' && 'expected_output' in value &&
    typeof value.expected_output === 'string' &&
    (!('input' in value) || value.input == null || typeof value.input === 'string')
}

// Convert both historical pairs and the intermediate cached-input format.
// Never infer public examples for new records without an explicit preview.
export function convertLegacyCode(data: StoredCode & { tests_shown?: number }): StoredCode {
  if (!Array.isArray(data?.tests) || !data.tests.length) return data
  const { tests, tests_shown, expected_outputs, solutions, ...fields } = data
  const raw: unknown[] = tests
  const oldPairs = raw.every(legacyPair)
  const hasSolution = !!solutions && Object.keys(solutions).length > 0
  if (!oldPairs && tests_shown === undefined && (hasSolution || !expected_outputs)) return data

  const pairs: Test[] = oldPairs
    ? raw.map(value => ({ input: value.input ?? '', output: value.expected_output }))
    : cachedTests(data)
  if (!pairs.length) return data
  const previewTests = fields.previewTests ?? pairs.slice(0, Math.max(0, tests_shown ?? 3))
  if (!hasSolution || isPairs(tests)) return { ...fields, tests: pairs, previewTests }
  return {
    ...fields, previewTests, solutions, tests: pairs.map(pair => pair.input ?? ''),
    expected_outputs: pairs.map(pair => pair.output),
  }
}
