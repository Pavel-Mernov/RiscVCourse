// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ContestMembers from '../ContestMembers'
import ContestTasks from '../ContestTasks'
import { ContestNavPanel } from '../contestNavPanel'

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ accessToken: 'token', getLogin: () => 'teacher@example.test' }) }))
vi.mock('../../context/ServerConnectionContext', () => ({
  useServerConnection: () => ({ contestApiUrl: 'https://contest.test', authApiUrl: 'https://auth.test' }),
}))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const tasks = [
  { id: 'second', name: 'Вторая', number_in_contest: 2 },
  { id: 'first', name: 'Первая', number_in_contest: 1 },
]

it('sorts the contest steps and marks the active task', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(tasks)))
  render(<ContestNavPanel contestId="intro" curTaskId="second" />)
  const nav = within(screen.getByRole('navigation', { name: 'Шаги контеста' }))
  expect((await nav.findByRole('link', { name: 'Шаг 1: Первая' })).getAttribute('href')).toBe('/tasks/first')
  expect(nav.getByRole('link', { name: 'Шаг 2: Вторая' }).getAttribute('aria-current')).toBe('step')
})

it('keeps the task on a failed deletion and removes it after a successful retry', async () => {
  const request = vi.fn()
    .mockImplementationOnce(async () => Response.json(tasks))
    .mockImplementationOnce(async () => new Response(null, { status: 500 }))
    .mockImplementationOnce(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', request)
  render(<ContestTasks id="intro" token="token" />)
  expect((await screen.findByRole('link', { name: 'Первая' })).getAttribute('href')).toBe('/tasks/first/edit')
  fireEvent.click(screen.getByRole('button', { name: 'Удалить задачу «Первая»' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Удаление задачи' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Удалить' }))
  expect((await dialog.findByRole('alert')).textContent).toMatch(/Не удалось удалить/)
  fireEvent.click(dialog.getByRole('button', { name: 'Удалить' }))
  expect(await screen.findByRole('link', { name: 'Вторая' })).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Первая' })).toBeNull()
  expect(request).toHaveBeenLastCalledWith('https://contest.test/tasks/first', expect.objectContaining({ method: 'DELETE' }))
})

it('shows a task load error', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 503 })))
  render(<ContestTasks id="intro" token="token" />)
  expect((await screen.findByRole('alert')).textContent).toBe('Не удалось загрузить задачи.')
})

it('finds an account and updates only the selected role on an existing contest', async () => {
  const request = vi.fn()
    .mockImplementationOnce(async () => Response.json({ canRead: ['old@example.test'], canWrite: [] }))
    .mockImplementationOnce(async () => Response.json([{ email: 'new@example.test', firstName: 'Анна' }]))
    .mockImplementationOnce(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', request)
  render(<ContestMembers id="intro" token="token" />)
  fireEvent.click(screen.getByRole('button', { name: 'Добавить участников' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Добавить участников' }))
  const account = await dialog.findByRole('checkbox', { name: /Анна/ })
  fireEvent.change(dialog.getByRole('textbox', { name: 'ФИО или email' }), { target: { value: 'new@' } })
  fireEvent.click(account)
  fireEvent.click(dialog.getByRole('button', { name: 'Сохранить' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(request).toHaveBeenLastCalledWith('https://contest.test/contests/intro', expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ canRead: ['old@example.test', 'new@example.test'] }),
  }))
})
