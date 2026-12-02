import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

const MAIN_SITE_URL = 'https://riscvcourse.ru'
const KEYCLOAK_ORIGIN = 'https://auth.riscvcourse.ru'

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

function App() {
  const params = new URLSearchParams(window.location.search)
  const isSuccess = params.get('status') === 'success'
  const confirmationUrl = getConfirmationUrl()
  const hasAction = params.has('action')

  return (
    <main className="page-shell">
      <a className="wordmark" href={MAIN_SITE_URL} aria-label="RiscVCourse — на главную">
        RiscV<span>Course</span>
      </a>

      <section className="confirm-card" aria-labelledby="page-title">
        <div className="code-mark" aria-hidden="true">
          <span>✓</span>
          <code>email.verify</code>
        </div>

        {isSuccess ? (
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

      <p className="footer-note">Практический курс по архитектуре и ассемблеру RISC-V</p>
    </main>
  )
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
