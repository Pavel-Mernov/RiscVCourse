export type CourseAccess = {
  days?: number
  duration_hours?: number | null
  access_months?: number | null
  access_from?: string | null
  access_until?: string | null
  sale_until?: string | null
}

export const courseDate = (iso: string) => iso.split('-').reverse().join('.')

export function courseAccessLabel(terms: CourseAccess) {
  if (terms.access_months) return `Доступ на ${terms.access_months} мес. с момента оплаты`
  if (terms.access_until) {
    const start = terms.access_from ? `с ${courseDate(terms.access_from)}` : 'с момента оплаты'
    return `Доступ ${start} по ${courseDate(terms.access_until)} включительно (МСК)`
  }
  const hours = terms.duration_hours || (terms.days ?? 0) * 24
  if (!hours) return 'Бессрочный доступ'
  return hours === 24 || hours % 24 ? `Доступ на ${hours} ч.` : `Доступ на ${hours / 24} дн.`
}

export const saleDeadline = (terms: CourseAccess) =>
  terms.sale_until ? `Купить можно по ${courseDate(terms.sale_until)} включительно (МСК)` : ''
