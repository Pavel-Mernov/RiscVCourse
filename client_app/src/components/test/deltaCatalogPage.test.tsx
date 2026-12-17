// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import DeltaCatalogPage from '../../screens/DeltaCatalogPage'

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    accessToken: 'teacher-token', isTokenValid: () => true, isUserValidTeacher: () => true,
  }),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('adds a common course to and removes it from the local Delta database', async () => {
  let local: Array<Record<string, unknown>> = []
  const course = { id: 'memory', title: 'Память RISC-V', is_active: true, paid_access: true }
  vi.stubGlobal('fetch', vi.fn(async (_url: string, options?: RequestInit) => {
    if (!options?.method) return Response.json({ source: [course], local })
    if (options.method === 'POST') {
      local = [{ ...course, imported_at: '2026-12-17T00:00:00Z' }]
      return Response.json(local[0])
    }
    if (options.method === 'DELETE') {
      local = []
      return Response.json({ removed: true })
    }
    throw new Error('Unexpected request')
  }))

  render(<DeltaCatalogPage />)
  const source = await screen.findByRole('region', { name: 'Общая база курсов' })
  fireEvent.click(within(source).getByRole('button', { name: 'Добавить в локальную БД' }))
  const localCatalog = screen.getByRole('region', { name: 'Локальная SQLite Delta' })
  expect(await within(localCatalog).findByText('Память RISC-V')).toBeTruthy()
  fireEvent.click(within(localCatalog).getByRole('button', { name: 'Удалить' }))
  await waitFor(() => expect(within(localCatalog).getByText('Локальная база пуста.')).toBeTruthy())
})
