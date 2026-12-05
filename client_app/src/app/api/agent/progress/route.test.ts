import { afterEach, expect, it, vi } from 'vitest'
import { POST } from './route'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('derives progress on the server and sends a normalized budget with a stable event key', async () => {
  vi.stubEnv('AGENT_API_UPSTREAM', 'http://bravo:8000')
  vi.stubEnv('AGENT_INTERNAL_SERVICE_TOKEN', 'fixture-service-token')
  vi.stubEnv('AGENT_KEYCLOAK_USERINFO_URL', 'https://id.example/userinfo')
  vi.stubEnv('AGENT_CONTEST_API', 'http://contests:3002/api')
  vi.stubEnv('AGENT_SUBMISSION_API', 'http://submissions:3004/api')
  const events: { key: string; kind: string; payload: object }[] = []
  const request = vi.fn(async (href: string | URL, init?: RequestInit) => {
    const url = new URL(href)
    if (url.pathname.endsWith('/userinfo')) return Response.json({ sub: 'learner', email: 'fixture@example.test' })
    if (url.pathname.endsWith('/offers/')) return Response.json([])
    if (url.pathname.endsWith('/tasks')) return Response.json([{ id: 'check', answer_type: 'code' }, { id: 'theory', answer_type: 'theory' }])
    if (url.pathname.endsWith('/submissions')) return Response.json([{ verdict: 'WA' }, { verdict: 'OK' }])
    if (url.pathname.endsWith('/events/')) {
      events.push(JSON.parse(String(init?.body)))
      return Response.json({ goal_id: 42 }, { status: 202 })
    }
    throw new Error('Unexpected request destination')
  })
  vi.stubGlobal('fetch', request)
  const send = (budgetRub: string, preferredTopic = "stack") => POST(new Request('http://localhost/api/agent/progress', {
    method: 'POST', headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify({ contestId: 'intro', budgetRub, preferredTopic, assigned: 777 }),
  }))
  expect((await send('-1')).status).toBe(400)
  expect((await send('120', 'unknown')).status).toBe(400)
  expect(request).not.toHaveBeenCalled()
  expect((await send('120')).status).toBe(202)
  expect((await send('120.00')).status).toBe(202)
  expect(events[0]).toMatchObject({
    kind: 'student.course_path_requested',
    payload: { contest_id: 'intro', assigned: 1, completed: 1, attempts: 2, budget_rub: '120.00', preferred_topic: 'stack' },
  })
  expect(events[1].key).toBe(events[0].key)
  expect((await send('120', 'memory')).status).toBe(202)
  expect(events[2].key).not.toBe(events[0].key)
})
