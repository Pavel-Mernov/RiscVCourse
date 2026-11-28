import { Button, Stack, TextField } from '@mui/material'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { useServerConnection } from '../context/ServerConnectionContext'

export default function Login() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const { setAccessToken } = useAuth()
  const { serverIp, mockAuth } = useServerConnection()
  const router = useRouter()
  const params = useSearchParams()

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const login = String(form.get('login') ?? '').trim()
    const password = String(form.get('password') ?? '').trim()
    setError('')
    setPending(true)
    try {
      const response = await fetch(`https://${serverIp}/${mockAuth}/api/login`, {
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

  return (
    <section className="frame content login">
      <Stack component="form" className="surface" spacing={2} onSubmit={signIn}>
        <h1>Вход</h1>
        <TextField name="login" label="Логин" autoComplete="username" required />
        <TextField name="password" label="Пароль" type="password" autoComplete="current-password" required />
        {error && <p role="alert">{error}</p>}
        <Button type="submit" variant="contained" disabled={pending}>
          {pending ? 'Входим…' : 'Войти через ЕЛК ВШЭ'}
        </Button>
      </Stack>
    </section>
  )
}
