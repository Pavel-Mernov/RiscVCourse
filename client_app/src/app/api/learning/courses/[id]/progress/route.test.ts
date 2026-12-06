import { afterEach, expect, it, vi } from 'vitest'
import { GET } from './route'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('checks access and reports only confirmed practice, suggesting help after repeated failures', async () => {
  vi.stubEnv('AGENT_CONTEST_API', 'http://contest.example/api')
  vi.stubEnv('AGENT_SUBMISSION_API', 'http://submissions.example/api')
  let allowed = false
  const request = vi.fn(async (url: URL, options: RequestInit) => {
    expect(options.headers).toMatchObject({ Authorization: 'Bearer learner' })
    if (url.hostname === 'contest.example') return allowed ? Response.json([
      { id: 'theory', answer_type: 'theory' },
      { id: 'solved', answer_type: 'code', learning_topic: 'registers', number_in_contest: 2 },
      { id: 'retry', answer_type: 'code', learning_topic: 'branches', number_in_contest: 3 },
      { id: 'new', answer_type: 'choice', number_in_contest: 4 },
    ]) : new Response(null, { status: 403 })
    expect(url.pathname).toBe('/api/learning-progress')
    expect(JSON.parse(String(options.body))).toEqual({ task_ids: ['solved', 'retry', 'new'] })
    return Response.json([
      { task_id: 'solved', attempts: 3, failed_attempts: 2, solved: true },
      { task_id: 'retry', attempts: 3, failed_attempts: 2, solved: false },
    ])
  })
  vi.stubGlobal('fetch', request)
  const send = () => GET(new Request('http://localhost/course', { headers: { Authorization: 'Bearer learner' } }),
    { params: Promise.resolve({ id: 'intro' }) })

  expect((await send()).status).toBe(403)
  expect(request).toHaveBeenCalledTimes(1)

  allowed = true
  const response = await send()
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(await response.json()).toEqual({
    total: 3, solved: 1, percent: 33, nextId: 'retry',
    practice: [
      { id: 'solved', status: 'solved', topic: 'registers' },
      { id: 'retry', status: 'needs_practice', topic: 'branches' },
      { id: 'new', status: 'untouched', topic: '' },
    ],
  })
})

it('validates the student token even when the course contains only theory', async () => {
  vi.stubEnv('AGENT_CONTEST_API', 'http://contest.example/api')
  vi.stubEnv('AGENT_SUBMISSION_API', 'http://submissions.example/api')
  const request = vi.fn(async (url: URL, options: RequestInit) => {
    if (url.hostname === 'contest.example') return Response.json([{ id: 'theory', answer_type: 'theory' }])
    expect(JSON.parse(String(options.body))).toEqual({ task_ids: [] })
    return new Response(null, { status: 401 })
  })
  vi.stubGlobal('fetch', request)
  const response = await GET(new Request('http://localhost/course', { headers: { Authorization: 'Bearer expired' } }),
    { params: Promise.resolve({ id: 'intro' }) })
  expect(response.status).toBe(401)
  expect(request).toHaveBeenCalledTimes(2)
})
