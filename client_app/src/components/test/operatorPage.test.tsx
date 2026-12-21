// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import AgentOperatorPage from '../../app/account/agent-operator/page'

const refreshAccessToken = vi.fn()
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
