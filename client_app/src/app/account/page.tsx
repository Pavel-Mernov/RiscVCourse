'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useServerConnection } from '../../context/ServerConnectionContext'
import { Navigate } from '../../navigation'

type Profile = { firstName?: string; lastName?: string }

export default function AccountPage() {
  const { ready, accessToken, isTokenValid, isUserValidTeacher, getLogin } = useAuth()
  const { authApiUrl } = useServerConnection()
  const signedIn = ready && isTokenValid()
  const email = signedIn ? getLogin() : undefined
  const teacher = signedIn && isUserValidTeacher()
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileError, setProfileError] = useState(false)

  useEffect(() => {
    if (!email || !accessToken) return
    const controller = new AbortController()
    fetch(`${authApiUrl}/users/${encodeURIComponent(email)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error('Profile unavailable')
      const data = await response.json()
      if (!controller.signal.aborted) {
        setProfile(data)
        setProfileError(false)
      }
    }).catch(() => {
      if (!controller.signal.aborted) setProfileError(true)
    })
    return () => controller.abort()
  }, [email, accessToken, authApiUrl])

  if (!ready) return <p className="frame content" role="status">Загружаем личный кабинет…</p>
  if (!signedIn) return <Navigate to="/login" />

  const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ')
  return (
    <section className="frame content">
      <div className="page-heading"><h1>Личный кабинет</h1></div>
      <div className="card-grid">
        <section className="surface">
          <h2>Профиль</h2>
          <dl className="account-profile">
            {name && <><dt>Имя</dt><dd>{name}</dd></>}
            {email && <><dt>Email</dt><dd>{email}</dd></>}
            <dt>Роль</dt><dd>{teacher ? 'Преподаватель' : 'Студент'}</dd>
          </dl>
          {profileError && <p className="muted" role="status">Не удалось загрузить дополнительные данные профиля.</p>}
        </section>
        <section className="surface course-card">
          <h2>Обучение</h2>
          <Link className="quiet-button" href="/report?view=personal">Учебный прогресс</Link>
          <Link className="quiet-button" href="/account/offers">Тарифы и предложения</Link>
          {teacher && <a className="quiet-button" href="https://students.riscvcourse.ru">Студенты</a>}
        </section>
      </div>
    </section>
  )
}
