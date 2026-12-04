'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useAuth } from '../context/AuthContext'
import { useServerConnection } from '../context/ServerConnectionContext'

export default function Navbar() {
  const pathname = usePathname()
  const { isTokenValid, isUserValidTeacher, setAccessToken } = useAuth()
  const signedIn = isTokenValid()
  const { authApiUrl } = useServerConnection()
  const signOut = async () => {
    try { await fetch(`${authApiUrl}/logout`, { method: 'POST', credentials: 'include' }) } finally { setAccessToken(undefined) }
  }
  const links = [
    { href: '/contests', label: 'Курсы' },
    ...(signedIn ? [{
      href: isUserValidTeacher() ? 'https://students.riscvcourse.ru' : '/report',
      label: isUserValidTeacher() ? 'Студенты' : 'Моё обучение',
    }] : []),
    { href: 'https://playground.riscvcourse.ru', label: 'Песочница' },
    ...(signedIn ? [{ href: '/account/offers', label: 'Покупки' }] : []),
  ]

  return (
    <header className="site-header">
      <div className="frame header-inner">
        <Link href="/" className="wordmark">RiscV<span>Course</span></Link>
        <nav aria-label="Главная навигация">
          {links.map(({ href, label }) => {
            const active = pathname === href || pathname.startsWith(href + '/') ||
              (href === '/contests' && pathname.startsWith('/tasks/'))
            return <Link key={href} href={href} data-active={active} aria-current={active ? 'page' : undefined}>{label}</Link>
          })}
        </nav>
        {signedIn
          ? <div className="actions">
              <Link className="quiet-button account-link" href="/account">Личный кабинет</Link>
              <button className="quiet-button" onClick={signOut}>Выйти</button>
            </div>
          : <div className="actions">
              <Link className="quiet-button" href="/login">Войти</Link>
              <Link className="quiet-button" href="/login?mode=register">Регистрация</Link>
            </div>}
      </div>
    </header>
  )
}
