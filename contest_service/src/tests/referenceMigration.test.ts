import type { CodeData } from '../models/task'
import { convertLegacyCode } from '../mongo/legacyCode'
import { selectReference } from '../selectReference'
import { templateSolution } from '../riscvReferences'

const legacy = {
  languages: ['python3'],
  tests: [{ id: 'a', input: '2\n3\n', expected_output: '5' }, { id: 'b', input: '0\n0\n', expected_output: '0' }],
} as unknown as CodeData
const task = {
  id: 'a', name: 'Сумма двух чисел', text: 'Сложите числа', contest_id: '1',
  answer_type: 'code' as const, task_data: legacy,
}

test('legacy conversion keeps pair ordering, optional stdin and empty stdout, and is idempotent', () => {
  const data = convertLegacyCode(legacy)
  const pairs = [{ input: '2\n3\n', output: '5' }, { input: '0\n0\n', output: '0' }]
  expect(data).toEqual({ languages: ['python3'], tests: pairs, previewTests: pairs })
  expect(convertLegacyCode({ ...legacy, tests_shown: 0 }).previewTests).toEqual([])
  expect(convertLegacyCode({ tests: ['x'], solutions: {}, expected_outputs: ['y'], tests_shown: 1 }))
    .toEqual({ tests: [{ input: 'x', output: 'y' }], previewTests: [{ input: 'x', output: 'y' }] })
  const manual = { tests: pairs }
  expect(convertLegacyCode(manual)).toBe(manual)
  expect(convertLegacyCode(data)).toBe(data)
  expect(convertLegacyCode({ tests: [{ expected_output: '' }] } as unknown as CodeData))
    .toEqual({ tests: [{ input: '', output: '' }], previewTests: [{ input: '', output: '' }] })
  const invalid = { tests: [{ input: 'bad' }] } as unknown as CodeData
  expect(convertLegacyCode(invalid)).toBe(invalid)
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
