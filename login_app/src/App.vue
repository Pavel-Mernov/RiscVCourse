<script setup>
import { onMounted, ref } from 'vue'
import { returnDestination, site } from './returnTo'

const authApi = import.meta.env.VITE_AUTH_API_URL || 'https://auth.riscvcourse.ru/api'
const confirmApp = import.meta.env.VITE_CONFIRM_APP_URL || 'https://confirm.riscvcourse.ru'
const query = new URLSearchParams(location.search)
const destination = returnDestination(query.get('returnTo'))
const mode = ref(query.get('mode') === 'register' ? 'register' : 'login')
const passwordVisible = ref(false)
const pending = ref(false)
const error = ref('')
const notice = ref('')
const signedIn = ref(false)
const teacher = ref(false)

function hasTeacherRole(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const roles = JSON.parse(atob(payload)).realm_access?.roles
    return Array.isArray(roles) && roles.includes('teacher')
  } catch {
    return false
  }
}

onMounted(async () => {
  try {
    const response = await fetch(`${authApi}/refresh`, {
      method: 'POST', credentials: 'include', signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return
    const { accessToken } = await response.json()
    teacher.value = hasTeacherRole(accessToken)
    signedIn.value = typeof accessToken === 'string' && accessToken.length > 0
  } catch {
    // Keep public navigation available if the session check fails.
  }
})

function setMode(next) {
  mode.value = next
  passwordVisible.value = false
  error.value = ''
  notice.value = ''
  if (next === 'register') query.set('mode', 'register')
  else query.delete('mode')
  const search = query.toString()
  history.replaceState(null, '', location.pathname + (search ? '?' + search : ''))
}

async function submit(event) {
  if (pending.value) return
  const registering = mode.value === 'register'
  const form = new FormData(event.currentTarget)
  const payload = registering ? {
    email: String(form.get('email')).trim(),
    firstName: String(form.get('firstName')).trim(),
    lastName: String(form.get('lastName')).trim(),
    password: String(form.get('password')),
    role: String(form.get('role')),
  } : {
    login: String(form.get('email')).trim(),
    password: String(form.get('password')),
  }
  pending.value = true
  error.value = ''
  notice.value = ''
  try {
    const response = await fetch(authApi + (registering ? '/register' : '/login'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000),
    })
    const result = await response.json().catch(() => ({}))
    if (!response.ok) {
      error.value = registering
        ? (typeof result.error === 'string' ? result.error : 'Не удалось зарегистрироваться.')
        : response.status === 401 ? 'Неверный логин или пароль.'
        : response.status === 403 && result.code === 'ACCOUNT_SETUP_REQUIRED'
          ? 'Для входа нужно завершить настройку аккаунта. Проверьте письмо с инструкциями или обратитесь к администратору.'
        : response.status >= 500 ? 'Сервис авторизации недоступен. Попробуйте ещё раз.'
        : 'Не удалось войти. Попробуйте ещё раз.'
      return
    }
    if (registering) {
      setMode('login')
      notice.value = result.emailVerificationRequired
        ? 'Подтвердите адрес по ссылке из письма, затем войдите.'
        : 'Аккаунт создан. Теперь войдите.'
    } else {
      if (typeof result.accessToken !== 'string' || !result.accessToken) throw new Error('Missing access token')
      location.replace(destination)
    }
  } catch {
    error.value = 'Сервис авторизации недоступен. Попробуйте ещё раз.'
  } finally {
    pending.value = false
  }
}

async function forgotPassword(event) {
  if (pending.value) return
  const form = event.currentTarget.form
  const emailInput = form?.elements.namedItem('email')
  if (!(emailInput instanceof HTMLInputElement) || !emailInput.reportValidity()) return

  pending.value = true
  error.value = ''
  notice.value = ''
  try {
    const response = await fetch(authApi + '/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailInput.value.trim() }),
      signal: AbortSignal.timeout(12000),
    })
    if (!response.ok) throw new Error('Password reset request failed')
    location.assign(confirmApp + '/?status=password-reset-email-sent')
  } catch {
    error.value = 'Не удалось отправить письмо. Попробуйте ещё раз.'
    pending.value = false
  }
}
</script>

<template>
  <header class="header">
    <a class="brand" :href="site"><img src="/riscvcourse-logo.png?v=74c32d29" width="32" height="32" alt="" /><span class="brand-text">RiscV<span>Course</span></span></a>
    <nav class="section-nav" aria-label="Главная навигация">
      <a href="https://riscvcourse.ru/contests">Курсы</a>
      <a v-if="signedIn && teacher" href="https://students.riscvcourse.ru">Студенты</a>
      <a href="https://playground.riscvcourse.ru">Песочница</a>
      <a v-if="signedIn" href="https://offers.riscvcourse.ru/">Покупки</a>
      <a v-if="signedIn && teacher" href="https://delta.riscvcourse.ru/delta">Delta</a>
    </nav>
  </header>
  <main>
    <section class="card" aria-labelledby="login-title">
      <h1 id="login-title">{{ mode === 'register' ? 'Регистрация' : 'Вход' }}</h1>
      <form :key="mode" @submit.prevent="submit">
        <fieldset :disabled="pending">
          <template v-if="mode === 'register'">
            <label>Имя<input name="firstName" autocomplete="given-name" required></label>
            <label>Фамилия<input name="lastName" autocomplete="family-name" required></label>
          </template>
          <label>Email<input name="email" type="email" :autocomplete="mode === 'register' ? 'email' : 'username'" required></label>
          <div class="password-field">
            <label for="password">{{ mode === 'register' ? 'Пароль (минимум 8 символов)' : 'Пароль' }}</label>
            <div class="password-input">
              <input id="password" name="password" :type="passwordVisible ? 'text' : 'password'"
                :autocomplete="mode === 'register' ? 'new-password' : 'current-password'"
                :minlength="mode === 'register' ? 8 : undefined" required>
              <button class="password-toggle" type="button"
                :aria-label="passwordVisible ? 'Скрыть пароль' : 'Показать пароль'"
                @click="passwordVisible = !passwordVisible">
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"
                  fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
                  <circle cx="12" cy="12" r="3" />
                  <path v-if="passwordVisible" d="m3 3 18 18" />
                </svg>
              </button>
            </div>
            <button v-if="mode === 'login'" class="forgot-password" type="button" @click="forgotPassword">
              Забыли пароль
            </button>
          </div>
          <label v-if="mode === 'register'">Роль
            <select name="role">
              <option value="student">Студент</option>
              <option value="teacher">Преподаватель</option>
            </select>
          </label>
          <p v-if="notice" role="status">{{ notice }}</p>
          <p v-if="error" class="error" role="alert">{{ error }}</p>
          <button class="primary" type="submit">
            {{ pending ? 'Подождите…' : mode === 'register' ? 'Зарегистрироваться' : 'Войти' }}
          </button>
          <button class="secondary" type="button" @click="setMode(mode === 'login' ? 'register' : 'login')">
            {{ mode === 'login' ? 'Создать аккаунт' : 'У меня уже есть аккаунт' }}
          </button>
        </fieldset>
      </form>
    </section>
  </main>
</template>
