'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useAuth } from '../context/AuthContext'
import { useSignOut } from '../context/useSignOut'

export default function Navbar() {
  const pathname = usePathname()
  const { isTokenValid, isUserValidTeacher } = useAuth()
  const signedIn = isTokenValid()
  const signOut = useSignOut()
  const links = [
    { href: '/contests', label: 'Курсы' },
    { href: 'https://students.riscvcourse.ru', label: 'Студенты' },
    { href: 'https://playground.riscvcourse.ru', label: 'Песочница' },
    { href: 'https://offers.riscvcourse.ru/', label: 'Покупки' },
    { href: 'https://delta.riscvcourse.ru/delta', label: 'Delta' },
  ]

  return (
    <header className="site-header">
      <div className="frame header-inner">
        <Link href="/" className="wordmark"><img src="/riscvcourse-logo.png" width="32" height="32" alt="" /><span className="wordmark-text">RiscV<span>Course</span></span></Link>
        <nav aria-label="Главная навигация">
          {links.map(({ href, label }) => {
            const active = pathname === href || pathname.startsWith(href + '/') ||
              (href === '/contests' && pathname.startsWith('/tasks/')) ||
              (label === 'Delta' && pathname === '/delta') || (label === 'Покупки' && pathname === '/offers')
            if (label === 'Покупки') {
              return <a key={href} href={href} data-active={active} aria-current={active ? 'page' : undefined}>{label}</a>
            }
            return <Link key={href} href={href} data-active={active} aria-current={active ? 'page' : undefined}>{label}</Link>
          })}
        </nav>
        {signedIn
          ? <div className="actions">
              {!isUserValidTeacher() && <Link className="quiet-button" href="/report">Моё обучение</Link>}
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
