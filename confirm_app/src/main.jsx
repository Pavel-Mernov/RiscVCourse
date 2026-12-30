import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

const MAIN_SITE_URL = 'https://riscvcourse.ru'
const KEYCLOAK_ORIGIN = 'https://auth.riscvcourse.ru'
const LOGIN_URL = 'https://login.riscvcourse.ru/'

function sessionRequest(action) {
  return fetch(`${KEYCLOAK_ORIGIN}/api/${action}`, {
    method: 'POST', credentials: 'include', signal: AbortSignal.timeout(8000),
  })
}

function hasTeacherRole(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const roles = JSON.parse(atob(payload)).realm_access?.roles
    return Array.isArray(roles) && roles.includes('teacher')
  } catch {
    return false
  }
}

function Header() {
  const [signedIn, setSignedIn] = useState(false)
  const [teacher, setTeacher] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      sessionRequest('refresh').then(async response => {
        if (!response.ok) return
        const { accessToken } = await response.json()
        setTeacher(hasTeacherRole(accessToken))
        setSignedIn(typeof accessToken === 'string' && accessToken.length > 0)
      }).catch(() => {})
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])

  async function signOut() {
    setPending(true)
    setError(false)
    try {
      if (!(await sessionRequest('logout')).ok) throw new Error('Logout failed')
      setSignedIn(false)
    } catch {
      setError(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <header className="site-header">
      <a className="wordmark" href={MAIN_SITE_URL} aria-label="RiscVCourse — на главную">
        <img src="/riscvcourse-logo.png?v=74c32d29" width="32" height="32" alt="" /><span className="wordmark-text">RiscV<span>Course</span></span>
      </a>
      <nav className="section-nav" aria-label="Главная навигация">
        <a href="https://riscvcourse.ru/contests">Курсы</a>
        {signedIn && teacher && <a href="https://students.riscvcourse.ru">Студенты</a>}
        <a href="https://playground.riscvcourse.ru">Песочница</a>
        {signedIn && <a href="https://offers.riscvcourse.ru/">Покупки</a>}
        {signedIn && teacher && <a href="https://delta.riscvcourse.ru/delta">Delta</a>}
      </nav>
      {signedIn && <div className="account-actions">
        <a href={`${MAIN_SITE_URL}/account`}>Личный кабинет</a>
        <button type="button" disabled={pending} onClick={() => void signOut()}>Выйти</button>
        {error && <p role="alert">Не удалось выйти. Попробуйте ещё раз.</p>}
      </div>}
    </header>
  )
}

function getConfirmationUrl() {
  const value = new URLSearchParams(window.location.search).get('action')
  if (!value) return null

  try {
    const url = new URL(value)
    const expectedPath = '/realms/riscvcourse/login-actions/'
    return url.origin === KEYCLOAK_ORIGIN && url.pathname.startsWith(expectedPath) ? url.href : null
  } catch {
    return null
  }
}

function SetPasswordForm({ action }) {
  function showCompletion(event) {
    try {
      const url = new URL(event.currentTarget.contentWindow.location.href)
      if (url.origin === location.origin && url.searchParams.get('status') === 'password-reset-success') {
        window.location.replace(LOGIN_URL)
      }
    } catch {
      // The Keycloak form runs on a different origin until it completes.
    }
  }

  return (
    <>
      <p className="eyebrow">Восстановление пароля</p>
      <h1 id="page-title">Новый пароль</h1>
      <iframe className="password-frame" src={action} referrerPolicy="origin" onLoad={showCompletion}
        title="Форма установки нового пароля" />
    </>
  )
}

function App() {
  const params = new URLSearchParams(window.location.search)
  const isSuccess = params.get('status') === 'success'
  const isPasswordResetEmailSent = params.get('status') === 'password-reset-email-sent'
  const isSetPassword = window.location.pathname.replace(/\/+$/, '') === '/set-password'
  const confirmationUrl = getConfirmationUrl()
  const hasAction = params.has('action')

  return (
    <>
      <Header />
      <main className="page-shell">
      <img className="background-logo" src="/riscvcourse-logo.png?v=74c32d29" alt="" aria-hidden="true" />

      <section className={isSetPassword && confirmationUrl ? 'confirm-card password-card' : 'confirm-card'} aria-labelledby="page-title">
        <div className="code-mark" aria-hidden="true">
          <span>✓</span>
          <code>{isPasswordResetEmailSent || isSetPassword ? 'password.reset' : 'email.verify'}</code>
        </div>

        {isSetPassword && confirmationUrl ? (
          <SetPasswordForm action={confirmationUrl} />
        ) : isSetPassword ? (
          <>
            <p className="eyebrow error-label">Ссылка недействительна</p>
            <h1 id="page-title">Не удалось продолжить</h1>
            <p className="description">Запросите новое письмо для восстановления пароля.</p>
            <a className="secondary-button" href={`${MAIN_SITE_URL}/login`}>Вернуться ко входу</a>
          </>
        ) : isPasswordResetEmailSent ? (
          <>
            <p className="eyebrow">Восстановление пароля</p>
            <h1 id="page-title">Проверьте почту</h1>
            <p className="description">Вам на почту пришло письмо со ссылкой для восстановления пароля.</p>
            <p className="hint">Если письма нет во входящих, проверьте папку «Спам».</p>
          </>
        ) : isSuccess ? (
          <>
            <p className="eyebrow">Адрес подтверждён</p>
            <h1 id="page-title">Регистрация завершена</h1>
            <p className="description">Теперь можно войти в RiscVCourse и приступить к курсу.</p>
            <a className="primary-button" href={`${MAIN_SITE_URL}/login`}>Перейти ко входу</a>
          </>
        ) : confirmationUrl ? (
          <>
            <p className="eyebrow">Почти готово</p>
            <h1 id="page-title">Подтвердите регистрацию</h1>
            <p className="description">
              Нажмите кнопку, чтобы подтвердить адрес электронной почты и активировать аккаунт RiscVCourse.
            </p>
            <a className="primary-button" href={confirmationUrl}>Подтвердить email</a>
            <p className="hint">Ссылка одноразовая и действует 24 часа.</p>
          </>
        ) : (
          <>
            <p className="eyebrow error-label">Ссылка недействительна</p>
            <h1 id="page-title">Не удалось продолжить</h1>
            <p className="description">
              {hasAction
                ? 'В ссылке подтверждения обнаружена ошибка. Используйте последнюю ссылку из письма.'
                : 'Откройте ссылку из письма, которое пришло после регистрации.'}
            </p>
            <a className="secondary-button" href={`${MAIN_SITE_URL}/login?mode=register`}>Вернуться к регистрации</a>
          </>
        )}
      </section>

      <p className="footer-note">Практический курс по архитектуре и ассемблеру RISC-V и другим языкам программирования</p>
      </main>
    </>
  )
}

const resetCompleted = new URLSearchParams(location.search).get('status') === 'password-reset-success'

if (resetCompleted && window.parent === window) {
  window.location.replace(LOGIN_URL)
} else if (!resetCompleted) createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
