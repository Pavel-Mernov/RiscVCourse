import { Button, MenuItem, Stack, TextField } from '@mui/material'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useServerConnection } from '../context/ServerConnectionContext'

export default function Login() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const { setAccessToken } = useAuth()
  const { authApiUrl } = useServerConnection()
  const router = useRouter()
  const params = useSearchParams()
  const mode = params.get('mode') === 'register' ? 'register' : 'login'

  function setMode(nextMode: 'login' | 'register') {
    const query = new URLSearchParams(params.toString())
    if (nextMode === 'register') query.set('mode', 'register')
    else query.delete('mode')
    const search = query.toString()
    router.replace(search ? `/login?${search}` : '/login')
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const login = String(form.get('login') ?? '').trim()
    const password = String(form.get('password') ?? '').trim()
    setError('')
    setPending(true)
    try {
      const response = await fetch(`${authApiUrl}/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login, password }),
      })
      if (!response.ok) {
        setError(response.status === 401 ? 'Неверный логин или пароль.' : 'Не удалось войти. Попробуйте ещё раз.')
        return
      }
      const { accessToken } = await response.json()
      if (typeof accessToken !== 'string') throw new Error('Missing access token')
      setAccessToken(accessToken)
      const returnTo = params.get('returnTo')
      const destination = (returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') && !returnTo.includes(String.fromCharCode(92)))
        ? new URL(returnTo, window.location.origin)
        : null
      router.replace(destination?.origin === window.location.origin
        ? destination.pathname + destination.search
        : '/report')
    } catch {
      setError('Не удалось войти. Попробуйте ещё раз.')
    } finally {
      setPending(false)
    }
  }

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const payload = { email: String(form.get('email') ?? '').trim(), password: String(form.get('password') ?? ''), firstName: String(form.get('firstName') ?? '').trim(), lastName: String(form.get('lastName') ?? '').trim(), role: String(form.get('role') ?? 'student') }
    setError(''); setPending(true)
    try {
      const response = await fetch(`${authApiUrl}/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) { setError(result.error || 'Не удалось зарегистрироваться.'); return }
      setMode('login')
      setError(result.emailVerificationRequired
        ? 'Проверьте почту. Перейдите по ссылке в письме, чтобы подтвердить адрес, затем войдите.'
        : 'Аккаунт создан. Теперь войдите.')
    } catch { setError('Сервис авторизации недоступен. Попробуйте ещё раз.') }
    finally { setPending(false) }
  }

  return (
    <section className="frame content login">
      <Stack component="form" className="surface" spacing={2} onSubmit={mode === 'login' ? signIn : register}>
        <h1>{mode === 'login' ? 'Вход' : 'Регистрация'}</h1>
        {mode === 'login' ? <>
          <TextField name="login" label="Email" type="email" autoComplete="username" required />
          <TextField name="password" label="Пароль" type="password" autoComplete="current-password" required />
        </> : <>
          <TextField name="firstName" label="Имя" autoComplete="given-name" required />
          <TextField name="lastName" label="Фамилия" autoComplete="family-name" required />
          <TextField name="email" label="Email" type="email" autoComplete="email" required />
          <TextField name="password" label="Пароль (минимум 8 символов)" type="password" inputProps={{ minLength: 8 }} autoComplete="new-password" required />
          <TextField name="role" label="Роль" select defaultValue="student" required>
            <MenuItem value="student">Студент</MenuItem><MenuItem value="teacher">Преподаватель</MenuItem>
          </TextField>
        </>}
        {error && <p role="alert">{error}</p>}
        <Button type="submit" variant="contained" disabled={pending} sx={{ fontWeight: 600 }}>
          {pending ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
        </Button>
        <Button type="button" variant="text" sx={{ fontWeight: 600 }} onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError('') }}>
          {mode === 'login' ? 'Создать аккаунт' : 'У меня уже есть аккаунт'}
        </Button>
      </Stack>
    </section>
  )
}
