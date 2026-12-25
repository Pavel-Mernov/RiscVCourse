import type { LearningSource } from './types'

type RefreshToken = () => Promise<string | undefined>

export async function requestOffer<T>(
  token: string,
  refreshAccessToken: RefreshToken,
  refreshPromise: { current: Promise<string | undefined> | null },
  path: string,
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  const requestSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
    : AbortSignal.timeout(15000)
  const request = (accessToken: string) => fetch(`/api/agent/${path}`, {
    method: body ? 'POST' : 'GET', signal: requestSignal,
    headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
  })
  let response = await request(token)
  if (response.status === 401 && !signal?.aborted) {
    if (!refreshPromise.current) {
      refreshPromise.current = refreshAccessToken().finally(() => { refreshPromise.current = null })
    }
    const refreshedToken = await refreshPromise.current
    if (refreshedToken && !signal?.aborted) response = await request(refreshedToken)
  }
  if (response.status === 204) return undefined as T
  const payload = await response.json()
  if (!response.ok) throw new Error(typeof payload.detail === 'string' ? payload.detail : `Ошибка агента (${response.status}).`)
  return payload
}

export async function fetchLearningCatalog(apiUrl: string, signal: AbortSignal): Promise<LearningSource[]> {
  const response = await fetch(`${apiUrl}/contests`, { signal })
  if (!response.ok) return []
  const value: unknown = await response.json()
  return Array.isArray(value) ? value : []
}
