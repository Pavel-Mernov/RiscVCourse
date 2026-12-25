// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import OffersPage from '../../../../offers_app/src/OffersPage'

const refreshAccessToken = vi.fn()
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    ready: true, accessToken: 'fixture-token', isTokenValid: () => true, isUserValidTeacher: () => false,
    refreshAccessToken,
  }),
}))
vi.mock('../../context/ServerConnectionContext', () => ({
  useServerConnection: () => ({ contestApiUrl: '/fixture-contests' }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  refreshAccessToken.mockReset()
})

it('refreshes one shared session and retries all purchase requests rejected with 401', async () => {
  refreshAccessToken.mockResolvedValue('fresh-token')
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/fixture-contests/contests') return Response.json([])
    if (new Headers(init?.headers).get('Authorization') === 'Bearer fresh-token') return Response.json([])
    return Response.json({ detail: 'Не удалось подтвердить вход.' }, { status: 401 })
  })
  vi.stubGlobal('fetch', fetch)

  render(<OffersPage />)

  expect(await screen.findByText('Платных курсов в продаже пока нет.')).toBeTruthy()
  expect(refreshAccessToken).toHaveBeenCalledOnce()
  expect(fetch.mock.calls.filter(([, init]) =>
    new Headers(init?.headers).get('Authorization') === 'Bearer fresh-token')).toHaveLength(6)
  expect(screen.queryByText(/Не удалось подтвердить вход/)).toBeNull()
})

it('shows available purchases without waiting for an unrelated slow endpoint', async () => {
  const course = { code: 'quick', course_id: 'quick-course', name: 'Быстрый курс', amount: '49.00', currency: 'RUB' }
  const fetch = vi.fn(async (url: string) => {
    if (url === '/api/agent/courses') return Response.json([course])
    if (url === '/api/agent/v1/reminders') return new Promise<Response>(() => {})
    return Response.json([])
  })
  vi.stubGlobal('fetch', fetch)

  render(<OffersPage />)

  expect(await screen.findByRole('heading', { name: 'Быстрый курс' })).toBeTruthy()
  expect(screen.queryByText('Загружаем данные…')).toBeNull()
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
