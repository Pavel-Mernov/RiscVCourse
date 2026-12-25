// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Navbar from '../navbar'

const auth = vi.hoisted(() => ({
  isTokenValid: vi.fn(),
  isUserValidTeacher: vi.fn(),
  setAccessToken: vi.fn(),
}))
const path = vi.hoisted(() => vi.fn())

vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('next/navigation', () => ({ usePathname: path }))

beforeEach(() => {
  path.mockReturnValue('/tasks/example')
  auth.isTokenValid.mockReturnValue(false)
  auth.isUserValidTeacher.mockReturnValue(false)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('Navbar', () => {
  it('shows login and registration for a guest', () => {
    render(<Navbar />)
    expect(screen.getByRole('link', { name: 'Войти' }).getAttribute('href')).toBe('/login')
    expect(screen.getByRole('link', { name: 'Регистрация' }).getAttribute('href')).toBe('/login?mode=register')
    expect(screen.queryByRole('link', { name: 'Личный кабинет' })).toBeNull()
    expect(screen.getByRole('navigation').querySelectorAll('a')).toHaveLength(5)
    expect(Array.from(screen.getByRole('navigation').querySelectorAll('a'), link => link.textContent))
      .toEqual(['Курсы', 'Студенты', 'Песочница', 'Покупки', 'Delta'])
    expect(screen.getByRole('link', { name: 'Курсы' }).getAttribute('aria-current')).toBe('page')
  })

  it.each([
    { teacher: false, label: 'Моё обучение', href: '/report' },
    { teacher: true, label: 'Студенты', href: 'https://students.riscvcourse.ru' },
  ])('links to $label and the account page after signing in', ({ teacher, label, href }) => {
    auth.isTokenValid.mockReturnValue(true)
    auth.isUserValidTeacher.mockReturnValue(teacher)
    render(<Navbar />)
    expect(screen.getByRole('link', { name: label }).getAttribute('href')).toBe(href)
    expect(screen.getByRole('link', { name: 'Личный кабинет' }).getAttribute('href')).toBe('/account')
    expect(screen.queryByRole('link', { name: 'Войти' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Delta' })?.getAttribute('href'))
      .toBe('https://delta.riscvcourse.ru/delta')
  })

  it('marks the purchases link active on the offers page', () => {
    path.mockReturnValue('/account/offers')
    auth.isTokenValid.mockReturnValue(true)
    render(<Navbar />)
    expect(screen.getByRole('link', { name: 'Покупки' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'Курсы' }).hasAttribute('aria-current')).toBe(false)
  })

  it('calls logout with cookies and clears the local access token', async () => {
    auth.isTokenValid.mockReturnValue(true)
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<Navbar />)
    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }))
    await waitFor(() => expect(auth.setAccessToken).toHaveBeenCalledWith(undefined))
    expect(fetchMock).toHaveBeenCalledWith('https://auth.riscvcourse.ru/api/logout', {
      method: 'POST', credentials: 'include',
    })
  })
})
