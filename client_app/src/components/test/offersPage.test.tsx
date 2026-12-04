// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import OffersPage from '../../app/account/offers/page'

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    ready: true, accessToken: 'fixture-token', isTokenValid: () => true, isUserValidTeacher: () => false,
  }),
}))
vi.mock('../../context/ServerConnectionContext', () => ({
  useServerConnection: () => ({ contestApiUrl: '/fixture-contests' }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('asks the buyer to confirm the server price before creating an order', async () => {
  const course = { code: 'lab-week', course_id: 'asm-basics', name: 'Практикум', amount: '99.00', currency: 'RUB' }
  const checkout = 'https://yoomoney.ru/checkout/test'
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith('/courses')) return Response.json([course])
    if (url.endsWith('/asm-basics/select')) {
      return Response.json({ id: 'quote', tariff: course.code, course_id: course.course_id, days: 0, amount: '89.00', currency: 'RUB', expires_at: '2100-12-01' })
    }
    if (url.endsWith('/quote/accept')) return Response.json({ order_id: 'order' }, { status: 202 })
    if (url.endsWith('/orders/order')) return Response.json({ id: 'order', status: 'pending', checkout_url: checkout })
    return Response.json([])
  })
  vi.stubGlobal('fetch', fetch)

  render(<OffersPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Купить «Практикум»' }))
  const confirm = await screen.findByRole('button', { name: /Подтвердить 89/ })
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/accept'))).toBe(false)

  fireEvent.click(confirm)
  const link = await screen.findByRole('link', { name: 'Перейти к оплате' })
  expect(link.getAttribute('href')).toBe(checkout)
  expect(fetch).toHaveBeenCalledWith('/api/agent/offers/quote/accept', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ accepted: true, amount: '89.00', currency: 'RUB' }),
  }))
})
