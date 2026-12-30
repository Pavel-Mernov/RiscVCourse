import { useEffect, useState } from 'react'
import type { CourseAccess } from '../courseAccess'

export type CoursePrice = CourseAccess & { course_id: string; amount: string; currency: string; description?: string }

export const formatCoursePrice = ({ amount, currency }: CoursePrice) =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency, maximumFractionDigits: 2 })
    .format(Number(amount))

export function useCoursePrices(enabled = true) {
  const [prices, setPrices] = useState<CoursePrice[]>()
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    fetch('/api/agent/courses', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Catalog unavailable')
        const data = await response.json()
        if (!Array.isArray(data)) throw new Error('Invalid catalog')
        if (!controller.signal.aborted) setPrices(data)
      })
      .catch(() => { if (!controller.signal.aborted) setUnavailable(true) })
    return () => controller.abort()
  }, [enabled])
  return { prices, unavailable }
}
