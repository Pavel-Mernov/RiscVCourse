export const site = 'https://riscvcourse.ru'
const purchaseOrigins = ['https://offers.riscvcourse.ru', 'https://operator.offers.riscvcourse.ru']

export function returnDestination(value) {
  if (value === 'https://delta.riscvcourse.ru/delta') return value
  if (value && purchaseOrigins.some(origin => value.startsWith(origin + '/')) && !value.includes('\\')) {
    const url = new URL(value)
    if (purchaseOrigins.includes(url.origin) && url.pathname === '/') return url.href
  }
  if (value?.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) {
    const url = new URL(value, site)
    if (url.origin === site && !/^\/login(?:\/|$)/.test(url.pathname)) return url.href
  }
  return site + '/report'
}
