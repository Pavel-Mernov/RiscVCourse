'use client'

import Close from '@mui/icons-material/Close'
import Menu from '@mui/icons-material/Menu'
import { useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useAuth } from '../context/AuthContext'
import { useSignOut } from '../context/useSignOut'

export default function Navbar() {
  const [expanded, setExpanded] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const pathname = usePathname()
  const { isTokenValid, isUserValidTeacher } = useAuth()
  const signedIn = isTokenValid()
  const teacher = signedIn && isUserValidTeacher()
  const signOut = useSignOut()
  const links = [
    { href: '/contests', label: 'Курсы' },
    ...(teacher ? [{ href: 'https://students.riscvcourse.ru', label: 'Студенты' }] : []),
    { href: 'https://playground.riscvcourse.ru', label: 'Песочница' },
    ...(signedIn ? [{ href: 'https://offers.riscvcourse.ru/', label: 'Покупки' }] : []),
    ...(teacher ? [{ href: 'https://delta.riscvcourse.ru/delta', label: 'Delta' }] : []),
  ]

  return (
    <header className="site-header" onKeyDown={event => {
      if (event.key === 'Escape' && expanded) {
        setExpanded(false)
        toggle.current?.focus()
      }
    }}>
      <div className="frame header-inner">
        <Link href="/" className="wordmark" onClick={() => setExpanded(false)}><img src="/riscvcourse-logo.png?v=74c32d29" width="32" height="32" alt="" /><span className="wordmark-text">RiscV<span>Course</span></span></Link>
        <button type="button" className="menu-toggle quiet-button" ref={toggle}
          aria-expanded={expanded} aria-controls="platform-links" onClick={() => setExpanded(!expanded)}>
          {expanded ? <Close /> : <Menu />} Меню
        </button>
        <div id="platform-links" className="platform-links" data-open={expanded}
          onClick={event => { if ((event.target as Element).closest('a,button')) setExpanded(false) }}>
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
                <Link className="action" href="/login?mode=register">Регистрация</Link>
              </div>}
        </div>
      </div>
    </header>
  )
}
