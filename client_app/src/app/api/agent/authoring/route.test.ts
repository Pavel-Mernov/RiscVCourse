import { afterEach, expect, it, vi } from 'vitest'
import { POST } from './route'

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

it.each([
    ['access', 'проверить права доступа'],
    ['generation', 'Сервис генерации не ответил вовремя'],
])('identifies the timed out service during %s', async (stage, message) => {
    vi.stubEnv('AGENT_API_UPSTREAM', 'http://agent.test')
    vi.stubEnv('AGENT_INTERNAL_SERVICE_TOKEN', 'fixture-service-token')
    const request = vi.fn()
    if (stage === 'generation') request.mockResolvedValueOnce(new Response(null, { status: 204 }))
    request.mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
    vi.stubGlobal('fetch', request)
    const result = await POST(new Request('https://course.test/api/agent/authoring', {
        method: 'POST', headers: { Authorization: 'Bearer teacher-token' }, body: '{}',
    }))
    expect(result.status).toBe(504)
    expect((await result.json()).detail).toContain(message)
})

it.each([
    [401, 200, 401],
    [403, 200, 403],
    [503, 200, 502],
    [204, 401, 502],
    [204, 200, 200],
])('handles contest access %s and Agent Service status %s', async (access, agent, expected) => {
    vi.stubEnv('AGENT_API_UPSTREAM', 'http://agent.test')
    vi.stubEnv('AGENT_INTERNAL_SERVICE_TOKEN', 'fixture-service-token')
    vi.stubEnv('AGENT_CONTEST_API', 'http://contests.test/api')
    const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: access }))
        .mockResolvedValueOnce(Response.json({ title: 'Курс', is_active: false }, { status: agent }))
    vi.stubGlobal('fetch', request)
    const body = JSON.stringify({ kind: 'contest', mode: 'create', prompt: 'Создай курс', context: {} })
    const result = await POST(new Request('https://course.test/api/agent/authoring', {
        method: 'POST', headers: { Authorization: 'Bearer teacher-token' }, body,
    }))
    expect(result.status).toBe(expected)
    expect(request).toHaveBeenNthCalledWith(1, new URL('http://contests.test/api/authoring/access'),
        expect.objectContaining({ headers: { Authorization: 'Bearer teacher-token' } }))
    expect(request).toHaveBeenCalledTimes(access === 204 ? 2 : 1)
    if (access === 204) {
        expect(request).toHaveBeenLastCalledWith(new URL('http://agent.test/api/internal/authoring/draft/'),
            expect.objectContaining({ method: 'POST', body, headers: {
                Authorization: 'Service fixture-service-token', 'Content-Type': 'application/json',
            } }))
    }
})

it('accepts a one-megabyte attachment through the authoring proxy', async () => {
    vi.stubEnv('AGENT_API_UPSTREAM', 'http://agent.test')
    vi.stubEnv('AGENT_INTERNAL_SERVICE_TOKEN', 'fixture-service-token')
    vi.stubEnv('AGENT_CONTEST_API', 'http://contests.test/api')
    vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(Response.json({ name: 'Задача', text: 'Условие' })))
    const body = JSON.stringify({
        kind: 'task', mode: 'create', prompt: 'Создай задачу', context: {},
        attachment: { name: 'data.txt', text: 'a'.repeat(1024 * 1024) },
    })
    const result = await POST(new Request('https://course.test/api/agent/authoring', {
        method: 'POST', headers: { Authorization: 'Bearer teacher-token' }, body,
    }))
    expect(result.status).toBe(200)
})
