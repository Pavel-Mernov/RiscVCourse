import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { jwtDecode } from 'jwt-decode'
import './styles.css'

const site = 'https://riscvcourse.ru'
const authApi = 'https://auth.riscvcourse.ru/api'
const loginUrl = `${site}/login?returnTo=%2Freport%2Fteacher`

type Student = { email: string; firstName?: string; lastName?: string; added_by?: string }
type Session = { token: string; email?: string; students: Student[] }
type Access = 'loading' | 'sign-in' | 'forbidden' | 'error' | Session

function accessStatus(status: number) {
  if (status === 401) return 'sign-in'
  if (status === 403) return 'forbidden'
  return 'error'
}

async function refreshToken() {
  const response = await fetch(`${authApi}/refresh`, {
    method: 'POST', credentials: 'include', signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) return { status: response.status }
  const { accessToken } = await response.json()
  if (typeof accessToken !== 'string' || !accessToken) throw new Error('Missing access token')
  return { token: accessToken as string }
}

function studentsRequest(token: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${token}`)
  return fetch(`${authApi}/students`, { ...init, headers, signal: AbortSignal.timeout(15000) })
}

async function loadSession(): Promise<Access> {
  const refresh = await refreshToken()
  if (!refresh.token) return accessStatus(refresh.status ?? 500)
  const token = refresh.token
  // The API verifies both the token and the teacher role before returning any data.
  const response = await studentsRequest(token)
  if (!response.ok) return accessStatus(response.status)
  const students = await response.json()
  if (!Array.isArray(students)) throw new Error('Invalid students response')
  const claims = jwtDecode<{ email?: string; preferred_username?: string }>(token)
  return { token, email: claims.email ?? claims.preferred_username, students }
}

function App() {
  const [access, setAccess] = useState<Access>('loading')
  const [attempt, setAttempt] = useState(0)
  const [logoutError, setLogoutError] = useState(false)
  const signedIn = typeof access === 'object' || access === 'forbidden'

  useEffect(() => {
    let active = true
    loadSession().then(
      session => { if (active) setAccess(session) },
      () => { if (active) setAccess('error') },
    )
    return () => { active = false }
  }, [attempt])

  async function logout() {
    setLogoutError(false)
    try {
      const response = await fetch(`${authApi}/logout`, { method: 'POST', credentials: 'include' })
      if (!response.ok) throw new Error('Logout failed')
      setAccess('sign-in')
    } catch {
      setLogoutError(true)
    }
  }

  return <>
    <header className="site-header">
      <div className="frame header-inner">
        <a className="wordmark" href={site}>RiscV<span>Course</span></a>
        <nav aria-label="Главная навигация">
          <a href={`${site}/contests`}>Каталог</a>
          {typeof access === 'object' && <a href="/" aria-current="page">Студенты</a>}
          {access === 'forbidden' && <a href={`${site}/report`}>Моё обучение</a>}
          <a href="https://playground.riscvcourse.ru">Песочница</a>
        </nav>
        {signedIn ? <div className="actions">
          <a className="quiet-button account-link" href={`${site}/account`}>Личный кабинет</a>
          <button className="quiet-button" onClick={() => void logout()}>Выйти</button>
        </div>
          : access !== 'loading' && <div className="actions">
            <a className="quiet-button" href={loginUrl}>Войти</a>
            <a className="quiet-button" href={`${site}/login?mode=register`}>Регистрация</a>
          </div>}
      </div>
    </header>
    <main className="frame content">
      <h1>Студенты</h1>
      {logoutError && <p role="alert">Не удалось завершить сеанс. Попробуйте ещё раз.</p>}
      {access === 'loading' && <p role="status">Проверяем доступ…</p>}
      {access === 'sign-in' && <p>Для доступа <a href={loginUrl}>войдите в аккаунт преподавателя</a>.</p>}
      {access === 'forbidden' && <p role="alert">403. Раздел доступен только преподавателям.</p>}
      {access === 'error' && <div role="alert">
        <p>Не удалось загрузить список студентов.</p>
        <button className="quiet-button" onClick={() => { setAccess('loading'); setAttempt(value => value + 1) }}>Повторить</button>
      </div>}
      {typeof access === 'object' && <Students session={access} onAccessLost={setAccess} />}
    </main>
  </>
}

function Students({ session, onAccessLost }: { session: Session; onAccessLost: (access: Access) => void }) {
  const [students, setStudents] = useState(session.students)
  const token = useRef(session.token)
  const dialog = useRef<HTMLDialogElement>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const teacher = session.email?.trim().toLowerCase()
  const isMine = (student: Student) => Boolean(teacher && student.added_by?.trim().toLowerCase() === teacher)
  const groups = [
    { title: 'Мои студенты', entries: students.filter(isMine) },
    { title: 'Остальные студенты', entries: students.filter(student => !isMine(student)) },
  ]

  async function addStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = event.currentTarget
    const request = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      let response = await studentsRequest(token.current, request)
      if (response.status === 401) {
        const refresh = await refreshToken()
        if (!refresh.token) {
          if (refresh.status === 401 || refresh.status === 403) onAccessLost(accessStatus(refresh.status))
          else setError('Не удалось обновить сеанс. Попробуйте ещё раз.')
          return
        }
        token.current = refresh.token
        response = await studentsRequest(token.current, request)
      }
      if (response.status === 401 || response.status === 403) {
        onAccessLost(accessStatus(response.status))
        return
      }
      const result = await response.json().catch(() => ({}))
      if (!response.ok || typeof result.email !== 'string') {
        setError(result.error || 'Не удалось добавить студента.')
        return
      }
      setStudents(current => [...current.filter(student => student.email !== result.email), result])
      form.reset()
      dialog.current?.close()
      setNotice('Студент добавлен. Для первого входа ему нужно открыть приглашение из письма и задать постоянный пароль.')
    } catch {
      setError('Не удалось получить ответ сервера. Проверьте список студентов перед повторной отправкой.')
    } finally {
      setSaving(false)
    }
  }

  return <>
    <button className="quiet-button" onClick={() => { setError(''); dialog.current?.showModal() }}>Добавить студента</button>
    {notice && <p role="status">{notice}</p>}
    {groups.map(({ title, entries }) => <section className="surface" key={title}>
      <h2>{title}</h2>
      {entries.length === 0 ? <p>В этом списке пока нет студентов.</p> : <ul>
        {entries.map(({ email, lastName, firstName }) => <li key={email}>
          <a href={`${site}/report?${new URLSearchParams({ userId: email })}`}>
            {[lastName, firstName].filter(Boolean).join(' ') || email}
          </a>
        </li>)}
      </ul>}
    </section>)}
    <dialog ref={dialog} aria-labelledby="dialog-title" onCancel={event => { if (saving) event.preventDefault() }}>
      <form onSubmit={addStudent}>
        <h2 id="dialog-title">Добавить студента</h2>
        <p>На email студента придёт приглашение для установки постоянного пароля.</p>
        <label>Имя<input name="firstName" autoFocus required /></label>
        <label>Фамилия<input name="lastName" required /></label>
        <label>Email<input name="email" type="email" required /></label>
        <label>Временный пароль (минимум 8 символов)<input name="password" type="password" autoComplete="new-password" minLength={8} required /></label>
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button className="quiet-button" type="button" disabled={saving} onClick={() => dialog.current?.close()}>Отменить</button>
          <button className="action" type="submit" disabled={saving}>{saving ? 'Добавляем…' : 'Добавить'}</button>
        </div>
      </form>
    </dialog>
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
