import { afterEach, expect, it, vi } from 'vitest'
import { POST } from './route'

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

it.each([true, false])('forwards authoring only for a verified teacher (%s)', async teacher => {
    vi.stubEnv('AGENT_API_UPSTREAM', 'http://agent.test')
    vi.stubEnv('AGENT_INTERNAL_SERVICE_TOKEN', 'fixture-service-token')
    vi.stubEnv('AGENT_KEYCLOAK_USERINFO_URL', 'https://identity.test/userinfo')
    const request = vi.fn().mockResolvedValueOnce(Response.json({ sub: 'teacher-id' }))
        .mockResolvedValueOnce(Response.json({ title: 'Контест', is_active: false }))
    vi.stubGlobal('fetch', request)
    const claims = Buffer.from(JSON.stringify({
        sub: 'teacher-id', realm_access: { roles: teacher ? ['teacher'] : ['student'] },
    })).toString('base64url')
    const token = `test.${claims}.signature`
    const body = JSON.stringify({ kind: 'contest', mode: 'create', prompt: 'Создай контест', context: {} })
    const result = await POST(new Request('https://course.test/api/agent/authoring', {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, body,
    }))
    expect(result.status).toBe(teacher ? 200 : 403)
    expect(request).toHaveBeenCalledTimes(teacher ? 2 : 1)
    if (teacher) {
        expect(request).toHaveBeenLastCalledWith(new URL('http://agent.test/api/internal/authoring/draft/'),
            expect.objectContaining({ method: 'POST', body, headers: {
                Authorization: 'Service fixture-service-token', 'Content-Type': 'application/json',
            } }))
    }
})
