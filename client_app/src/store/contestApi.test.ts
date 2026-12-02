import { afterEach, describe, expect, it, vi } from 'vitest'
import { contestApi } from './contestApi'
import { makeStore } from './store'

const apiUrl = 'https://example.test/api'
const store = makeStore()

afterEach(() => {
  store.dispatch(contestApi.util.resetApiState())
  vi.unstubAllGlobals()
})

describe('contestApi', () => {
  it('loads and caches the catalog for the same API URL', async () => {
    const contests = [{ id: 'one', title: 'RISC-V', is_active: true }]
    const fetchMock = vi.fn().mockResolvedValue(Response.json(contests))
    vi.stubGlobal('fetch', fetchMock)
    const first = store.dispatch(contestApi.endpoints.getContests.initiate(apiUrl))
    expect(await first.unwrap()).toEqual(contests)
    const second = store.dispatch(contestApi.endpoints.getContests.initiate(apiUrl))
    expect(await second.unwrap()).toEqual(contests)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect((fetchMock.mock.calls[0][0] as Request).url).toBe(`${apiUrl}/contests`)
  })

  it('treats HTTP 204 as an empty catalog', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
    await expect(store.dispatch(contestApi.endpoints.getContests.initiate(apiUrl)).unwrap()).resolves.toEqual([])
  })

  it('rejects a successful response with an invalid catalog shape', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ contests: [] })))
    await expect(store.dispatch(contestApi.endpoints.getContests.initiate(apiUrl)).unwrap()).rejects.toMatchObject({
      status: 'CUSTOM_ERROR',
    })
  })

  it('preserves the status of a failed request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error: 'Unavailable' }, { status: 503 })))
    await expect(store.dispatch(contestApi.endpoints.getContests.initiate(apiUrl)).unwrap()).rejects.toMatchObject({
      status: 503,
    })
  })
})
