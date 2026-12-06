const loginOrigin = 'https://login.riscvcourse.ru'

export function loginUrl(options: { mode?: string; returnTo?: string } = {}) {
  const url = new URL('/', loginOrigin)
  if (options.mode === 'register') url.searchParams.set('mode', 'register')
  if (options.returnTo) url.searchParams.set('returnTo', options.returnTo)
  return url.href
}

export function redirectToLogin() {
  window.location.replace(loginUrl({
    returnTo: window.location.origin === 'https://delta.riscvcourse.ru' && window.location.pathname === '/delta'
      ? 'https://delta.riscvcourse.ru/delta'
      : window.location.pathname + window.location.search + window.location.hash,
  }))
}
