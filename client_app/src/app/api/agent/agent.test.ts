import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET, POST } from './[...path]/route'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const context = (...path: string[]) => ({ params: Promise.resolve({ path }) })

describe('Agent Service proxy', () => {
  it('keeps internal routes inaccessible even to authenticated browser clients', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const response = await POST(new Request('http://localhost/api/agent/internal/events', {
      method: 'POST', headers: { Authorization: 'Bearer buyer-token' },
    }), context('internal', 'events'))
    expect(response.status).toBe(404)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('requires a bearer token for buyer data', async () => {
    const response = await GET(new Request('http://localhost/api/agent/orders'), context('orders'))
    expect(response.status).toBe(401)
  })

  it('passes exact consent terms and the buyer token to Bravo', async () => {
    vi.stubEnv('AGENT_API_UPSTREAM', 'http://bravo-api:8000')
    const fetch = vi.fn().mockResolvedValue(Response.json({ order_id: 'order' }, { status: 202 }))
    vi.stubGlobal('fetch', fetch)
    const id = '12345678-1234-1234-1234-123456789012'
    const body = JSON.stringify({ accepted: true, amount: '441.00', currency: 'RUB' })
    const response = await POST(new Request(`http://localhost/api/agent/offers/${id}/accept`, {
      method: 'POST', headers: { Authorization: 'Bearer buyer-token' }, body,
    }), context('offers', id, 'accept'))
    expect(response.status).toBe(202)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(fetch).toHaveBeenCalledWith(new URL(`http://bravo-api:8000/api/offers/${id}/accept/`), expect.objectContaining({
      body, headers: { Authorization: 'Bearer buyer-token', 'Content-Type': 'application/json' },
    }))
  })
})
