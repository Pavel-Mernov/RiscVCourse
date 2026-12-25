// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import AgentOperatorPage from '../../../../operator_offers_app/src/OperatorPage.jn'

const refreshAccessToken = vi.fn()

it('switches sections with buttons and shows the task list in a readable format', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/tasks')
    ? Response.json([{
      id: 42, goal_id: 7, phase: 'plan', status: 'PENDING', steps: 1, failures: 0,
      due_at: '2026-12-21T12:00:00Z', llm_cost_usd: '0.005',
    }])
    : Response.json({ items: [] })))

  render(<AgentOperatorPage />)
  const tasks = screen.getByRole('button', { name: 'Задачи' })
  fireEvent.click(tasks)

  expect(tasks.getAttribute('aria-pressed')).toBe('true')
  expect(await screen.findByRole('heading', { name: 'Задача №42' })).toBeTruthy()
  expect(screen.getByText('В очереди')).toBeTruthy()
  expect(screen.getByText('Планирование')).toBeTruthy()
})
let accessToken = 'old-token'

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    ready: true, accessToken, getLogin: () => 'operator', isTokenValid: () => true,
    isUserValidTeacher: () => true, refreshAccessToken,
  }),
}))
vi.mock('../../context/ServerConnectionContext', () => ({
  useServerConnection: () => ({ contestApiUrl: '/fixture-contests' }),
}))
vi.mock('../../store/contestApi', () => ({
  useGetContestsQuery: () => ({ currentData: [] }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  refreshAccessToken.mockReset()
  accessToken = 'old-token'
})

it('stops after the refreshed token is rejected even when the auth context updates', async () => {
  const fetch = vi.fn(async () => Response.json({ detail: 'Токен отклонён.' }, { status: 401 }))
  vi.stubGlobal('fetch', fetch)
  const page = render(<AgentOperatorPage />)
  refreshAccessToken.mockImplementation(async () => {
    accessToken = 'fresh-token'
    page.rerender(<AgentOperatorPage />)
    return accessToken
  })

  expect((await screen.findByRole('alert')).textContent).toContain('Токен отклонён.')
  expect(refreshAccessToken).toHaveBeenCalledOnce()
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('refreshes the shared session when Agent Service rejects the operator token', async () => {
  refreshAccessToken.mockResolvedValue('fresh-token')
  const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
    new Headers(init?.headers).get('Authorization') === 'Bearer fresh-token'
      ? Response.json({ items: [] })
      : Response.json({ detail: 'Не удалось подтвердить вход.' }, { status: 401 }))
  vi.stubGlobal('fetch', fetch)

  render(<AgentOperatorPage />)

  expect(await screen.findByText('Целей пока нет.')).toBeTruthy()
  expect(refreshAccessToken).toHaveBeenCalledOnce()
  expect(fetch).toHaveBeenLastCalledWith('/api/agent/agents/goals', expect.objectContaining({
    headers: expect.objectContaining({ Authorization: 'Bearer fresh-token' }),
  }))
  expect(screen.queryByText(/Не удалось подтвердить вход/)).toBeNull()
})

it('stops a slow load with a clear retry action', async () => {
  const fetch = vi.fn()
    .mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError'))
    .mockResolvedValueOnce(Response.json({ items: [] }))
  vi.stubGlobal('fetch', fetch)

  render(<AgentOperatorPage />)

  expect(await screen.findByText('Agent Service отвечает слишком долго. Попробуйте ещё раз.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
  expect(await screen.findByText('Целей пока нет.')).toBeTruthy()
  expect(fetch).toHaveBeenCalledTimes(2)
})
