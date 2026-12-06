export const site = 'https://riscvcourse.ru'

export function returnDestination(value) {
  if (value === 'https://delta.riscvcourse.ru/delta') return value
  if (value?.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) {
    const url = new URL(value, site)
    if (url.origin === site && !/^\/login(?:\/|$)/.test(url.pathname)) return url.href
  }
  return site + '/report'
}
