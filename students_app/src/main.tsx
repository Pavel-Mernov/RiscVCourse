import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { jwtDecode } from 'jwt-decode'
import './styles.css'

const site = 'https://riscvcourse.ru'
const authApi = 'https://auth.riscvcourse.ru/api'
const loginUrl = `${site}/login?returnTo=%2Freport%2Fteacher`

const frame = 'mx-auto w-[calc(100%_-_2rem)] max-w-6xl'
const actions = 'flex flex-wrap items-center gap-2.5'
const button = 'inline-flex min-h-[2.65rem] cursor-pointer items-center rounded-lg px-3.5 py-2 font-bold disabled:cursor-default disabled:opacity-65'
const quietButton = `${button} bg-accent-soft text-accent hover:bg-accent-hover`
const headerButton = `${quietButton} font-brand text-[.72rem] uppercase`
const navLink = 'rounded-lg px-3 py-2 font-brand text-[.72rem] font-bold uppercase text-muted hover:bg-accent-hover hover:text-accent aria-[current=page]:bg-accent-hover aria-[current=page]:text-accent'
const link = 'text-accent underline underline-offset-4'
const heading = 'mb-3 text-xl font-bold uppercase'
const field = 'w-full min-w-0 rounded-lg border border-field px-2.5 py-2'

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
    <header className="border-b border-edge bg-white">
      <div className={`${frame} flex min-h-18 flex-wrap items-center gap-x-[clamp(.65rem,3vw,2.5rem)] gap-y-2 py-2.5`}>
        <a className="inline-flex shrink-0 items-center gap-2 font-brand text-xl font-black uppercase" href={site}>
          <img className="shrink-0 rounded-full" src="/riscvcourse-logo.png" width="32" height="32" alt="" />
          <span>RiscV<span className="text-accent">Course</span></span>
        </a>
        <nav aria-label="Главная навигация" className="flex flex-1 flex-wrap gap-1 max-[560px]:order-1 max-[560px]:basis-full">
          <a className={navLink} href={`${site}/contests`}>Курсы</a>
          <a className={navLink} href="/" aria-current="page">Студенты</a>
          <a className={navLink} href="https://playground.riscvcourse.ru">Песочница</a>
          <a className={navLink} href="https://offers.riscvcourse.ru/">Покупки</a>
          <a className={navLink} href="https://delta.riscvcourse.ru/delta">Delta</a>
        </nav>
        {signedIn ? <div className={actions}>
          {access === 'forbidden' && <a className={headerButton} href={`${site}/report`}>Моё обучение</a>}
          <a className={`${button} font-brand text-[.72rem] uppercase text-accent-dark hover:underline`} href={`${site}/account`}>Личный кабинет</a>
          <button className={headerButton} onClick={() => void logout()}>Выйти</button>
        </div>
          : access !== 'loading' && <div className={actions}>
            <a className={headerButton} href={loginUrl}>Войти</a>
            <a className={headerButton} href={`${site}/login?mode=register`}>Регистрация</a>
          </div>}
      </div>
    </header>
    <main className={`${frame} py-[clamp(1.5rem,5vw,4rem)]`}>
      <h1 className="mb-3 text-[clamp(1.65rem,4vw,2.5rem)] font-bold uppercase">Студенты</h1>
      {logoutError && <p role="alert">Не удалось завершить сеанс. Попробуйте ещё раз.</p>}
      {access === 'loading' && <p role="status">Проверяем доступ…</p>}
      {access === 'sign-in' && <p>Для доступа <a className={link} href={loginUrl}>войдите в аккаунт преподавателя</a>.</p>}
      {access === 'forbidden' && <p role="alert">403. Раздел доступен только преподавателям.</p>}
      {access === 'error' && <div role="alert">
        <p>Не удалось загрузить список студентов.</p>
        <button className={`${quietButton} mt-2`} onClick={() => { setAccess('loading'); setAttempt(value => value + 1) }}>Повторить</button>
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
    <button className={quietButton} onClick={() => { setError(''); dialog.current?.showModal() }}>Добавить студента</button>
    {notice && <p role="status">{notice}</p>}
    {groups.map(({ title, entries }) => <section className="mt-4 w-full max-w-[58rem] rounded-2xl border border-edge bg-white p-5" key={title}>
      <h2 className={heading}>{title}</h2>
      {entries.length === 0 ? <p>В этом списке пока нет студентов.</p> : <ul className="list-disc space-y-2.5 ps-5">
        {entries.map(({ email, lastName, firstName }) => {
          const name = [lastName, firstName].filter(Boolean).join(' ')
          return <li className="wrap-anywhere" key={email}>
            <a className={link} href={`${site}/report?${new URLSearchParams({ userId: email })}`}>
              {name ? `${name} (${email})` : email}
            </a>
          </li>
        })}
      </ul>}
    </section>)}
    <dialog className="m-auto w-[calc(100%_-_2rem)] max-w-lg rounded-2xl border border-edge bg-white p-5 text-ink backdrop:bg-ink/55" ref={dialog} aria-labelledby="dialog-title" onCancel={event => { if (saving) event.preventDefault() }}>
      <form className="grid gap-2.5" onSubmit={addStudent}>
        <h2 className={heading} id="dialog-title">Добавить студента</h2>
        <p>На email студента придёт приглашение для установки постоянного пароля.</p>
        <label className="grid gap-2">Имя<input className={field} name="firstName" autoFocus required /></label>
        <label className="grid gap-2">Фамилия<input className={field} name="lastName" required /></label>
        <label className="grid gap-2">Email<input className={field} name="email" type="email" required /></label>
        <label className="grid gap-2">Временный пароль (минимум 8 символов)<input className={field} name="password" type="password" autoComplete="new-password" minLength={8} required /></label>
        {error && <p role="alert">{error}</p>}
        <div className={actions}>
          <button className={quietButton} type="button" disabled={saving} onClick={() => dialog.current?.close()}>Отменить</button>
          <button className={`${button} bg-accent text-white hover:bg-accent-dark`} type="submit" disabled={saving}>{saving ? 'Добавляем…' : 'Добавить'}</button>
        </div>
      </form>
    </dialog>
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
