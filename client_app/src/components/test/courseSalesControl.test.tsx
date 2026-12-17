// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import CourseSalesControl from '../CourseSalesControl'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('opens paid course sales with explicit terms and then closes them', async () => {
  let active = false
  const request = vi.fn(async (_url: string, options?: RequestInit) => {
    if (!options?.method) return Response.json({ configured: false, active, amount: null, currency: 'RUB', days: 30, paid_access: true })
    const body = JSON.parse(String(options.body))
    active = body.active
    if (active) expect(body).toEqual({ active: true, amount: '990.50', days: 45 })
    return Response.json({ configured: true, active, amount: '990.50', currency: 'RUB', days: 45, paid_access: true })
  })
  vi.stubGlobal('fetch', request)
  render(<CourseSalesControl courseId="memory" token="teacher" />)

  fireEvent.click(await screen.findByRole('button', { name: 'Открыть продажи' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Цена, ₽' }), { target: { value: '990,50' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Срок доступа, дней' }), { target: { value: '45' } })
  fireEvent.click(screen.getByRole('button', { name: 'Открыть продажи' }))
  expect(await screen.findByRole('button', { name: 'Закрыть продажи' })).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Закрыть продажи' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Открыть продажи' })).toBeTruthy())
})
