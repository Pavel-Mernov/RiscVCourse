<script setup>
import { ref } from 'vue'
import { returnDestination, site } from './returnTo'

const authApi = import.meta.env.VITE_AUTH_API_URL || 'https://auth.riscvcourse.ru/api'
const query = new URLSearchParams(location.search)
const destination = returnDestination(query.get('returnTo'))
const mode = ref(query.get('mode') === 'register' ? 'register' : 'login')
const pending = ref(false)
const error = ref('')
const notice = ref('')

function setMode(next) {
  mode.value = next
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
        : response.status === 401 ? 'Неверный логин или пароль.' : 'Не удалось войти. Попробуйте ещё раз.'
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
</script>

<template>
  <header class="header">
    <a class="brand" :href="site">RiscV<span>Course</span></a>
    <a :href="site + '/contests'">Каталог</a>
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
          <label>
            {{ mode === 'register' ? 'Пароль (минимум 8 символов)' : 'Пароль' }}
            <input name="password" type="password"
              :autocomplete="mode === 'register' ? 'new-password' : 'current-password'"
              :minlength="mode === 'register' ? 8 : undefined" required>
          </label>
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
