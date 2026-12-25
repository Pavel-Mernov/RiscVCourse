export async function api(token: string, path: string, method = 'GET', body?: object, signal?: AbortSignal,
  refreshAccessToken?: () => Promise<string | undefined>) {
  const requestSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(8000)])
    : AbortSignal.timeout(8000)
  const request = (accessToken: string) => fetch(`/api/agent/${path}`, {
    method, signal: requestSignal,
    headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
  })
  let response = await request(token)
  if (response.status === 401 && refreshAccessToken && !requestSignal.aborted) {
    const refreshedToken = await refreshAccessToken()
    if (refreshedToken && !requestSignal.aborted) response = await request(refreshedToken)
  }
  const result = await response.json()
  if (response.status === 403) throw new Error('Кабинет доступен только оператору Agent Service.')
  if (path === 'agents/pricing/preview' && response.status === 422 && result.allowed === false) return result
  if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : JSON.stringify(result))
  return result
}
