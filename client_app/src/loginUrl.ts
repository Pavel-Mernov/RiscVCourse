const loginOrigin = 'https://login.riscvcourse.ru'

export function loginUrl(options: { mode?: string; returnTo?: string } = {}) {
  const url = new URL('/', loginOrigin)
  if (options.mode === 'register') url.searchParams.set('mode', 'register')
  if (options.returnTo) url.searchParams.set('returnTo', options.returnTo)
  return url.href
}

export function redirectToLogin() {
  const { origin, pathname, search, hash } = window.location
  const onOffers = pathname === '/' && (
    origin === 'https://offers.riscvcourse.ru' || origin === 'https://operator.offers.riscvcourse.ru'
  )
  window.location.replace(loginUrl({
    returnTo: onOffers ? origin + pathname + search + hash
      : origin === 'https://delta.riscvcourse.ru' && pathname === '/delta'
      ? 'https://delta.riscvcourse.ru/delta'
      : pathname + search + hash,
  }))
}
