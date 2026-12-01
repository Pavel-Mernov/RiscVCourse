import Link from 'next/link'

export const metadata = { title: 'Подтверждение регистрации' }

export default function RegistrationConfirmedPage() {
  return (
    <section className="frame content login">
      <div className="surface">
        <h1>Подтверждение регистрации</h1>
        <p className="muted">
          После подтверждения адреса в Keycloak можно войти в аккаунт.
          Если вы ещё не подтвердили адрес, откройте ссылку из письма.
        </p>
        <div className="actions">
          <Link className="action" href="/login">Перейти ко входу</Link>
        </div>
      </div>
    </section>
  )
}
