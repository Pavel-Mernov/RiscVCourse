import type { Collection } from 'mongodb'
import type { Task } from '../models/task'
import { convertLegacyCode, migrateCodeTests, type MigrationTask } from '../mongo/legacyCode'
import { selectReference } from '../selectReference'
import { templateSolution } from '../riscvReferences'

const legacy = {
  languages: ['python3'],
  tests: [{ id: 'a', input: '2\n3\n', expected_output: '5' }, { id: 'b', input: '0\n0\n', expected_output: '0' }],
} satisfies MigrationTask['task_data']
const task = {
  id: 'a', name: 'Сумма двух чисел', text: 'Сложите числа', contest_id: '1',
  answer_type: 'code' as const, task_data: legacy,
}

test('legacy conversion keeps pair ordering, optional stdin and empty stdout, and is idempotent', () => {
  const data = convertLegacyCode(legacy)
  const pairs = [{ input: '2\n3\n', output: '5' }, { input: '0\n0\n', output: '0' }]
  expect(data).toEqual({ languages: ['python3'], tests: ['2\n3\n', '0\n0\n'], expected_outputs: ['5', '0'], previewTests: pairs })
  expect(convertLegacyCode({ ...legacy, tests_shown: 0 })?.previewTests).toEqual([])
  expect(convertLegacyCode({ tests: ['x'], solutions: {}, expected_outputs: ['y'], tests_shown: 1 }))
    .toEqual({ tests: ['x'], solutions: {}, expected_outputs: ['y'], previewTests: [{ input: 'x', output: 'y' }] })
  expect(convertLegacyCode({ tests: pairs })).toEqual({ tests: data?.tests, expected_outputs: ['5', '0'], previewTests: [] })
  expect(convertLegacyCode(data!)).toEqual(data)
  expect(convertLegacyCode({ tests: [{ expected_output: '' }] }))
    .toEqual({ tests: [''], expected_outputs: [''], previewTests: [{ input: '', output: '' }] })
  expect(convertLegacyCode({ tests: [{ input: 'bad' }] })).toBeNull()
  expect(convertLegacyCode({ tests: pairs, expected_outputs: ['wrong', '0'] })).toBeNull()
  expect(convertLegacyCode({ tests: [pairs[0], 'mixed'] })).toBeNull()
})

test('startup moves pairs into the private cache once, preserving examples and references', async () => {
  const original = { tests: [{ output: '' }, { input: '2', output: '4\n' }], points: 2,
    previewTests: [{ input: '5', output: '25' }], solutions: { python3: 'print(int(input())**2)' } }
  const row = { ...task, _id: 'a', task_data: original }
  const find = jest.fn(() => [row])
  const updateOne = jest.fn().mockResolvedValue({ matchedCount: 1 })
  await migrateCodeTests({ find, updateOne } as unknown as Collection<Task>)
  expect(find).toHaveBeenCalledWith({ answer_type: 'code', $or: [
    { 'task_data.tests.0': { $type: 'object' } }, { 'task_data.tests_shown': { $exists: true } },
  ] })
  const converted = { ...original, tests: ['', '2'], expected_outputs: ['', '4\n'] }
  expect(updateOne).toHaveBeenCalledWith({ _id: 'a', answer_type: 'code', task_data: original },
    { $set: { task_data: converted } })
  expect(convertLegacyCode(converted)).toEqual(converted)
})

test('startup leaves conflicting, incomplete and concurrently edited records untouched', async () => {
  const rows = [
    { ...task, _id: 'conflict', task_data: { ...legacy, expected_outputs: ['wrong', '0'] } },
    { ...task, _id: 'missing', task_data: { tests: ['a'], tests_shown: 1, expected_outputs: [] } },
    { ...task, _id: 'edited' },
  ]
  const find = jest.fn(() => rows)
  const updateOne = jest.fn().mockResolvedValue({ matchedCount: 0 })
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await migrateCodeTests({ find, updateOne } as unknown as Collection<Task>)
    expect(updateOne).toHaveBeenCalledTimes(1)
    expect(updateOne).toHaveBeenCalledWith({ _id: 'edited', answer_type: 'code', task_data: legacy }, expect.anything())
    expect(warn).toHaveBeenCalledTimes(3)
  } finally {
    warn.mockRestore()
  }
})

test('selects one allowed language, verifies all old outputs, and skips unsupported or ambiguous tasks', async () => {
  const token = process.env.INTERNAL_SERVICE_TOKEN
  process.env.INTERNAL_SERVICE_TOKEN = 'test'
  const run = jest.spyOn(global, 'fetch')
    .mockResolvedValueOnce(Response.json({ expected_outputs: ['5\n', '0\n'] }))
    .mockResolvedValueOnce(Response.json({ expected_outputs: ['5', '1'] }))
  try {
    const data = await selectReference(task)
    expect(Object.keys(data.solutions)).toEqual(['python3'])
    expect(data.expected_outputs).toEqual(['5\n', '0\n'])
    await expect(selectReference(task)).rejects.toThrow('№2')
    await expect(selectReference(task, { riscv: 'ecall' })).rejects.toThrow('разрешённых')
    await expect(selectReference({ ...task, name: 'Иная задача' })).rejects.toThrow('Нужен один эталон')
    expect(run).toHaveBeenCalledTimes(2)
  } finally {
    run.mockRestore()
    if (token === undefined) delete process.env.INTERNAL_SERVICE_TOKEN
    else process.env.INTERNAL_SERVICE_TOKEN = token
  }
})

test('selects the wide RISC-V sum for legacy tasks and preserves out-of-range answers', async () => {
  const token = process.env.INTERNAL_SERVICE_TOKEN
  process.env.INTERNAL_SERVICE_TOKEN = 'test'
  const tests = [
    { input: '1000000000\n2000000000\n', output: '3000000000\n' },
    { input: '-2147483648\n-2147483648\n', output: '-4294967296\n' },
  ]
  const run = jest.spyOn(global, 'fetch').mockImplementationOnce(async (_, init) => {
    const { solutions, tests: inputs } = JSON.parse(String(init?.body))
    expect(solutions).toEqual({ riscv: templateSolution('wide-sum') })
    return Response.json({ expected_outputs: inputs.map((input: string) =>
      input.trim().split('\n').map(BigInt).reduce((a, b) => a + b).toString()) })
  })
  try {
    const data = await selectReference({ ...task, task_data: { languages: ['riscv', 'c'], tests } })
    expect(data.expected_outputs).toEqual(['3000000000', '-4294967296'])
    expect(data.solutions.riscv).toBeTruthy()
  } finally {
    run.mockRestore()
    if (token === undefined) delete process.env.INTERNAL_SERVICE_TOKEN
    else process.env.INTERNAL_SERVICE_TOKEN = token
  }
})
