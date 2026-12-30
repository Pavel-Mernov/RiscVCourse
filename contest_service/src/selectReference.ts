import type { CodeData, Task } from './models/task'
import { cachedTests, prepareCode, ReferenceError } from './reference'
import { convertLegacyCode } from './mongo/legacyCode'
import { templateSolution } from './riscvReferences'

// A title selects a candidate only. A mismatch on any old test vetoes the write.
const exercises = new Map([
  ['сложить два числа', 'registers-2'],
  ['сумма двух чисел', 'wide-sum'],
  ['выбрать большее число', 'branches-4'],
  ['максимум из двух чисел', 'branches-4'],
  ['сумма элементов массива', 'memory-2'],
  ['максимум в массиве', 'memory-4'],
  ['функция абсолютного значения', 'stack-2'],
  ['двойная сумма модулей', 'stack-4'],
  ['вычисление факториала', 'factorial'],
  ['факториал', 'factorial'],
  ['числа фибоначчи', 'fibonacci'],
  ['наибольший общий делитель', 'gcd'],
])

const pythonExpressions = new Map([
  ['registers-2', 'sum(a)'],
  ['wide-sum', 'sum(a)'],
  ['branches-4', 'max(a)'],
  ['memory-2', 'sum(a[1:])'],
  ['memory-4', 'max(a[1:])'],
  ['stack-2', 'abs(a[0])'],
  ['stack-4', 'sum(map(abs, a))'],
  ['factorial', 'math.factorial(a[0])'],
  ['gcd', 'math.gcd(*a)'],
])

function candidate(name: string, data: CodeData): NonNullable<CodeData['solutions']> {
  const key = exercises.get(name.trim().toLowerCase())
  if (!key) return {}
  const allowed = data.languages?.length ? data.languages : ['riscv', 'python3']
  const riscv = templateSolution(key)
  if (riscv && allowed.includes('riscv')) return { riscv }
  if (!allowed.includes('python3')) return {}
  if (key === 'fibonacci')
    return { python3: 'a, b = 0, 1\nfor _ in range(int(input())):\n    a, b = b, a + b\nprint(a)' }
  const expression = pythonExpressions.get(key)
  return expression ? { python3: `import math, sys\na = list(map(int, sys.stdin.read().split()))\nprint(${expression})` } : {}
}

export async function selectReference(task: Extract<Task, { answer_type: 'code' }>, supplied?: CodeData['solutions']) {
  const data = convertLegacyCode(task.task_data)
  const original = cachedTests(data)
  if (!original.length) throw new ReferenceError('Нет полного набора прежних ответов')
  const solutions = supplied ?? candidate(task.name, data)
  if (Object.keys(solutions).length !== 1)
    throw new ReferenceError('Нужен один эталон на разрешённом языке')
  const result = await prepareCode({ ...data, tests: original.map(pair => pair.input ?? ''), solutions })
  const mismatch = original.findIndex((test, index) =>
    test.output.trim() !== result.expected_outputs?.[index]?.trim())
  if (mismatch !== -1) throw new ReferenceError('Расхождение на тесте №' + (mismatch + 1))
  return { ...result, solutions }
}
