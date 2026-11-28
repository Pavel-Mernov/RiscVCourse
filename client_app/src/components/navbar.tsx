'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useAuth } from '../context/AuthContext'

export default function Navbar() {
  const pathname = usePathname()
  const { isTokenValid, isUserValidTeacher, setAccessToken } = useAuth()
  const signedIn = isTokenValid()
  const links = [
    { href: '/contests', label: 'Каталог' },
    ...(signedIn ? [{
      href: isUserValidTeacher() ? '/report/teacher' : '/report',
      label: isUserValidTeacher() ? 'Успеваемость' : 'Моё обучение',
    }] : []),
    { href: '/playground', label: 'Песочница' },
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
          ? <button className="quiet-button" onClick={() => setAccessToken(undefined)}>Выйти</button>
          : <Link className="quiet-button" href="/login">Войти</Link>}
      </div>
    </header>
  )
}
