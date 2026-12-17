// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { DELETE, POST } from './route'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('copies the authoritative course snapshot into Delta after checking teacher access', async () => {
  vi.stubEnv('AGENT_CONTEST_API', 'http://contest/api')
  vi.stubEnv('DELTA_API_UPSTREAM', 'http://delta:8080')
  vi.stubEnv('DELTA_SERVICE_TOKEN', 'x'.repeat(32))
  const course = { id: 'memory', title: 'Память', is_active: true, paid_access: true }
  const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith('/authoring/access')) return new Response(null, { status: 204 })
    if (url.endsWith('/contests/memory')) return Response.json(course)
    if (url.endsWith('/courses/memory') && init?.method === 'PUT') {
      expect(init.headers).toMatchObject({ Authorization: `Service ${'x'.repeat(32)}` })
      expect(JSON.parse(String(init.body))).toEqual(course)
      return Response.json({ ...course, imported_at: 'now' })
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)

  const response = await POST(new Request('http://local/api/delta/courses', {
    method: 'POST', headers: { Authorization: 'Bearer teacher' }, body: JSON.stringify({ courseId: 'memory' }),
  }))
  expect(response.status).toBe(200)
  expect(fetchMock).toHaveBeenCalledTimes(3)
})

it('requires a bearer token before deleting a local course', async () => {
  const response = await DELETE(new Request('http://local/api/delta/courses?courseId=memory', { method: 'DELETE' }))
  expect(response.status).toBe(401)
})
