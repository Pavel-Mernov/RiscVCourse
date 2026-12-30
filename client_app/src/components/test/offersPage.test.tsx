// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import OffersPage from '../../../../offers_app/src/OffersPage.jn'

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

it('shows scheduled access without offering to buy or start the same course twice', async () => {
  const course = { course_id: 'future', name: 'Весна', amount: '100', currency: 'RUB',
    access_from: '2099-03-01', access_until: '2099-04-30', sale_until: '2099-02-28' }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/courses')) return Response.json([course])
    if (url.endsWith('/licenses')) return Response.json([{
      order_id: '1', starts_at: '2099-02-28T21:00:00Z', order__offer__catalog_snapshot: course,
    }])
    return Response.json([])
  }))
  render(<OffersPage />)
  expect(await screen.findByText(/Оплачено.*01.03.2099.*30.04.2099/)).toBeTruthy()
  expect(screen.getByText(/Купить можно по 28.02.2099/)).toBeTruthy()
  expect(screen.queryByText(/Бессрочный доступ|Продолжить курс|Купить «Весна»/)).toBeNull()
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

it('submits the selected course, budget and topic from the recommendation form', async () => {
  const fetch = vi.fn(async (url: string) => {
    if (url === '/fixture-contests/contests') {
      return Response.json([{ id: 'intro', title: 'Введение', is_active: true }])
    }
    if (url === '/api/agent/courses') {
      return Response.json([{
        code: 'memory', course_id: 'memory', prerequisite_course_id: 'intro',
        name: 'Память', amount: '100', currency: 'RUB',
      }])
    }
    if (url === '/api/agent/progress') return Response.json({ goal_id: 1 })
    return Response.json([])
  })
  vi.stubGlobal('fetch', fetch)

  render(<OffersPage />)
  fireEvent.change(await screen.findByLabelText('Курс для проверки прогресса'), { target: { value: 'intro' } })
  fireEvent.change(screen.getByLabelText('Бюджет, ₽'), { target: { value: '120' } })
  fireEvent.change(screen.getByLabelText('Что хотите изучить'), { target: { value: 'memory' } })
  fireEvent.click(screen.getByRole('button', { name: 'Подобрать курс' }))

  expect(await screen.findByText('Проверяем ваш прогресс и доступные курсы.')).toBeTruthy()
  expect(fetch).toHaveBeenCalledWith('/api/agent/progress', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ contestId: 'intro', budgetRub: '120', preferredTopic: 'memory' }),
  }))
})
