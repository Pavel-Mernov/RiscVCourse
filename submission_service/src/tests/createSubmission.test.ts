import type { Pool } from 'pg'
import { createSubmission } from '../sql/createSubmission'

jest.mock('../sql/sqlPool', () => ({ sqlPool: {} }))

test.each([
  ['multiline code', 'a = int(input())\nprint(a + 1)'],
  ['multiple answers', ['один', 'два']],
] as const)('writes %s as JSON', async (_label, value) => {
  const text = typeof value === 'string' ? value : [...value]
  const query = jest.fn()
  await createSubmission({
    submission_id: 'submission',
    task_id: 'task',
    student_id: 'student',
    timestamp: '2026-12-02T00:00:00Z',
    text,
  }, { query } as unknown as Pool)

  expect(JSON.parse(query.mock.calls[0][1][4])).toEqual(text)
})
