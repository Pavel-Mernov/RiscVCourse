import type { Collection } from 'mongodb'
import type { Task } from '../models/task'
import { migrateBatch } from '../referenceBatch'
import { MigrationUnavailable } from '../deepseekReference'

const manual = {
  tests: [{ input: '2', output: '4' }, { input: '3', output: '9' }],
  previewTests: [{ input: '5', output: '25' }], languages: ['python3'], points: 7,
}
const code = { python3: 'print(int(input())**2)' }
const legacy = (id: string) => ({
  _id: id, id, contest_id: 'course', name: 'Квадрат', text: 'Возведите число в квадрат.',
  answer_type: 'code', task_data: manual,
})
const draft = (id: string) => Response.json({
  id, name: 'Changed', text: 'Different', answer_type: 'code',
  task_data: { solutions: code, tests: ['wrong'], points: 1, previewTests: [] },
})
const checked = () => Response.json({ expected_outputs: ['4\n', '9'] })
const options = { apply: true, deepseek: true, limit: 10, supplied: {} }
const previousEnv = { ...process.env }

function store(rows: unknown[]) {
  const find = jest.fn(() => rows)
  const updateOne = jest.fn(async (_filter: unknown, _update: unknown) => ({ matchedCount: 1 }))
  return { collection: { find, updateOne } as unknown as Collection<Task>, find, updateOne }
}

beforeEach(() => {
  process.env.AGENT_API_UPSTREAM = 'http://agent.test/'
  process.env.AGENT_INTERNAL_SERVICE_TOKEN = 'agent-token'
  process.env.INTERNAL_SERVICE_TOKEN = 'check-token'
  process.env.CHECK_SERVICE_URL = 'http://check.test'
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(global, 'fetch').mockRejectedValue(new Error('Unexpected request'))
})
afterEach(() => {
  jest.restoreAllMocks()
  process.env = { ...previousEnv }
})

test('uses the edit-task protocol sequentially and writes only verified data from each original', async () => {
  const db = store([legacy('a'), { ...legacy('done'), task_data: { solutions: code } }, legacy('b')])
  const send = jest.mocked(global.fetch)
    .mockResolvedValueOnce(draft('a')).mockResolvedValueOnce(checked())
    .mockResolvedValueOnce(draft('b')).mockResolvedValueOnce(checked())
  const counts = await migrateBatch(db.collection, options)
  expect(counts).toEqual({ existing: 1, verified: 2, migrated: 2, skipped: 0 })
  expect(send.mock.calls.map(([url]) => String(url))).toEqual([
    'http://agent.test/api/internal/authoring/draft/', 'http://check.test/internal/reference',
    'http://agent.test/api/internal/authoring/draft/', 'http://check.test/internal/reference',
  ])
  const request = send.mock.calls[0]![1]!
  expect(request.headers).toMatchObject({ Authorization: 'Service agent-token' })
  expect(JSON.parse(String(request.body))).toMatchObject({
    kind: 'task', mode: 'edit', context: { task: { id: 'a', task_data: { ...manual, tests: ['2', '3'] } } },
  })
  expect(JSON.parse(String(request.body)).context.task.task_data).not.toHaveProperty('expected_outputs')
  expect(JSON.parse(String(request.body)).context.task).not.toHaveProperty('_id')
  expect(send.mock.calls[1]![1]!.headers).toMatchObject({ 'X-Internal-Token': 'check-token' })
  expect(JSON.parse(String(send.mock.calls[1]![1]!.body))).toEqual({ tests: ['2', '3'], solutions: code })
  expect(db.updateOne.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[2]!)
  expect(db.updateOne).toHaveBeenNthCalledWith(1, legacy('a'), {
    $set: { task_data: { ...manual, tests: ['2', '3'], solutions: code, expected_outputs: ['4\n', '9'] } },
  })
})

test('verifies against the migrated cache and leaves already converted tasks alone', async () => {
  const data = { ...manual, tests: ['2', '3'], expected_outputs: ['4', '9'] }
  const db = store([{ ...legacy('a'), task_data: data }, { ...legacy('b'), task_data: { ...data, solutions: code } }])
  const send = jest.mocked(global.fetch).mockResolvedValueOnce(draft('a')).mockResolvedValueOnce(checked())
  expect(await migrateBatch(db.collection, options)).toEqual({ existing: 1, verified: 1, migrated: 1, skipped: 0 })
  expect(send).toHaveBeenCalledTimes(2)
  expect(JSON.parse(String(send.mock.calls[0]![1]!.body)).context.task.task_data).toEqual({ ...manual, tests: data.tests })
  expect(db.updateOne).toHaveBeenCalledTimes(1)
})

test('revises incomplete JSON once and respects the dry run, limit and course filter', async () => {
  const db = store([legacy('a'), legacy('b')])
  const send = jest.mocked(global.fetch)
    .mockResolvedValueOnce(Response.json({ raw_result: '{"id":' }, { status: 422 }))
    .mockResolvedValueOnce(draft('a')).mockResolvedValueOnce(checked())
  const result = await migrateBatch(db.collection, { ...options, apply: false, limit: 1, contest: 'course' })
  expect(db.find).toHaveBeenCalledWith({ answer_type: 'code', contest_id: 'course' }, expect.anything())
  expect(result.verified).toBe(1)
  expect(send).toHaveBeenCalledTimes(3)
  expect(JSON.parse(String(send.mock.calls[1]![1]!.body))).toMatchObject({
    raw_result: '{"id":', revision_prompt: expect.any(String),
  })
  expect(db.updateOne).not.toHaveBeenCalled()
})

test('skips persistent mismatches and does not overwrite a concurrent edit', async () => {
  const db = store([legacy('a'), legacy('b')])
  db.updateOne.mockResolvedValueOnce({ matchedCount: 0 })
  const bad = () => Response.json({ expected_outputs: ['4', '8'] })
  const send = jest.mocked(global.fetch)
    .mockResolvedValueOnce(draft('a')).mockResolvedValueOnce(bad())
    .mockResolvedValueOnce(draft('a')).mockResolvedValueOnce(bad())
    .mockResolvedValueOnce(draft('b')).mockResolvedValueOnce(checked())
  const result = await migrateBatch(db.collection, options)
  expect(JSON.parse(String(send.mock.calls[2]![1]!.body)).revision_prompt).toContain('№2')
  expect(result.skipped).toBe(2)
  expect(result.migrated).toBe(0)
  expect(db.updateOne).toHaveBeenCalledTimes(1)
  expect(db.updateOne).toHaveBeenCalledWith(legacy('b'), expect.anything())
})

test('stops on provider outage and never sends tasks without original answers', async () => {
  const db = store([{ ...legacy('empty'), task_data: { tests: [] } }, legacy('a'), legacy('b')])
  const send = jest.mocked(global.fetch).mockResolvedValueOnce(Response.json({ detail: 'Баланс' }, { status: 503 }))
  await expect(migrateBatch(db.collection, options)).rejects.toThrow(MigrationUnavailable)
  expect(send).toHaveBeenCalledTimes(1)
  expect(db.updateOne).not.toHaveBeenCalled()
})

test('revises a timed-out reference once, skips a second timeout and saves the next task', async () => {
  const db = store([legacy('counter'), legacy('next')])
  const timeout = () => Response.json({ error: 'Превышено время проверки всех тестов' }, { status: 504 })
  const send = jest.mocked(global.fetch)
    .mockResolvedValueOnce(draft('counter')).mockResolvedValueOnce(timeout())
    .mockResolvedValueOnce(draft('counter')).mockResolvedValueOnce(timeout())
    .mockResolvedValueOnce(draft('next')).mockResolvedValueOnce(checked())
  const counts = await migrateBatch(db.collection, options)
  expect(counts).toEqual({ existing: 0, verified: 1, migrated: 1, skipped: 1 })
  expect(send).toHaveBeenCalledTimes(6)
  expect(JSON.parse(String(send.mock.calls[2]![1]!.body)).revision_prompt).toContain('Превышено время')
  expect(db.updateOne).toHaveBeenCalledTimes(1)
  expect(db.updateOne).toHaveBeenCalledWith(legacy('next'), expect.anything())
})

test('stops on an unreachable compiler without paying for another draft', async () => {
  const db = store([legacy('a'), legacy('b')])
  const send = jest.mocked(global.fetch)
    .mockResolvedValueOnce(draft('a'))
    .mockResolvedValueOnce(Response.json({ error: 'Сервис компиляции недоступен' }, { status: 502 }))
  await expect(migrateBatch(db.collection, options)).rejects.toThrow(MigrationUnavailable)
  expect(send).toHaveBeenCalledTimes(2)
  expect(db.updateOne).not.toHaveBeenCalled()
})
