import { compile } from './compiler.js'

const authApi = 'https://auth.riscvcourse.ru/api'
const accountActions = document.querySelector('#account-actions')
const signOut = document.querySelector('#sign-out')
const signOutError = document.querySelector('#sign-out-error')
const guestActions = document.querySelector('#guest-actions')
const learningLink = document.querySelector('#learning-link')

function showAccount(signedIn, teacher = false) {
  accountActions.hidden = !signedIn
  guestActions.hidden = signedIn
  learningLink.hidden = !signedIn || teacher
}

function isTeacher(accessToken) {
  try {
    const payload = accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), char => char.charCodeAt(0))))
    const roles = claims.realm_access?.roles
    return Array.isArray(roles) && roles.includes('teacher')
  } catch {
    return false
  }
}

function sessionRequest(action) {
  return fetch(`${authApi}/${action}`, {
    method: 'POST', credentials: 'include', signal: AbortSignal.timeout(8000),
  })
}

sessionRequest('refresh').then(async response => {
  if (!response.ok) return showAccount(false)
  const { accessToken } = await response.json()
  showAccount(typeof accessToken === 'string' && accessToken.length > 0, isTeacher(accessToken))
}).catch(() => showAccount(false))
signOut.addEventListener('click', async () => {
  signOut.disabled = true
  signOutError.textContent = ''
  try {
    if (!(await sessionRequest('logout')).ok) throw new Error('Logout failed')
    showAccount(false)
  } catch {
    signOutError.textContent = 'Не удалось выйти. Попробуйте ещё раз.'
  } finally {
    signOut.disabled = false
  }
})

const languages = {
  riscv: ['RISC-V', '.s,.asm,.riscv'],
  asm: ['Assembly x64 (NASM)', '.asm,.nasm'],
  python3: ['Python 3', '.py'],
  js: ['JavaScript', '.js,.mjs,.cjs'],
  ts: ['TypeScript', '.ts,.mts,.cts'],
  jn: ['JunoScript', '.jn'],
  java: ['Java', '.java'],
  kotlin: ['Kotlin', '.kt,.kts'],
  c: ['C', '.c,.h'],
  'c++': ['C++', '.cpp,.cc,.cxx,.hpp,.h'],
  'c#': ['C#', '.cs'],
  php: ['PHP', '.php'],
  go: ['Go', '.go'],
  rust: ['Rust', '.rs'],
}

const form = document.querySelector('#playground')
const language = document.querySelector('#language')
const code = document.querySelector('#code')
const input = document.querySelector('#input')
const file = document.querySelector('#source-file')
const fileStatus = document.querySelector('#file-status')
const runStatus = document.querySelector('#run-status')
const output = document.querySelector('#output')
const resultPlaceholder = document.querySelector('#result-placeholder')
const error = document.querySelector('#error')
const registers = document.querySelector('#registers')
const button = form.querySelector('button')
const maxBytes = 10 * 1024
const encoder = new TextEncoder()
const endpoints = {
  riscv: '/api/compiler/riscv',
  python3: '/api/compiler/python',
}

for (const [id, [label]] of Object.entries(languages)) language.add(new Option(label, id))

function updateLanguage() {
  file.accept = languages[language.value][1]
  const supported = language.value in endpoints
  button.disabled = !supported
  runStatus.textContent = supported ? '' : 'Для этого языка пока не подключён компилятор. Код можно загрузить и отредактировать.'
}

language.addEventListener('change', updateLanguage)
updateLanguage()

file.addEventListener('change', async () => {
  const source = file.files[0]
  if (!source) return
  file.value = ''
  try {
    if (source.size > maxBytes) throw new Error('Файл превышает 10 КиБ.')
    const extension = source.name.slice(source.name.lastIndexOf('.')).toLowerCase()
    const matches = Object.keys(languages).filter(id => languages[id][1].split(',').includes(extension))
    if (!matches.length) throw new Error('Расширение файла не поддерживается.')
    const sourceCode = new TextDecoder('utf-8', { fatal: true }).decode(await source.arrayBuffer())
    if (!sourceCode.trim()) throw new Error('Файл пуст.')
    if (!matches.includes(language.value)) language.value = matches[0]
    updateLanguage()
    code.value = sourceCode
    fileStatus.textContent = `Загружен файл ${source.name}`
  } catch (cause) {
    fileStatus.textContent = cause instanceof TypeError ? 'Файл должен быть в кодировке UTF-8.' : cause.message
  }
})

form.addEventListener('submit', async event => {
  event.preventDefault()
  if (button.disabled) return
  if (!code.value.trim() || encoder.encode(code.value).length > maxBytes) {
    runStatus.textContent = 'Введите код размером до 10 КиБ.'
    return
  }
  for (const field of form.elements) field.disabled = true
  resultPlaceholder.hidden = true
  output.textContent = ''
  error.hidden = true
  registers.hidden = true
  runStatus.textContent = 'Выполняется…'
  try {
    const result = await compile(endpoints[language.value], code.value, input.value)
    output.textContent = result.output ?? ''
    if (!result.output && !result.error && !result.registers?.length) {
      resultPlaceholder.textContent = 'Программа завершилась без вывода.'
      resultPlaceholder.hidden = false
    }
    error.textContent = result.error ?? ''
    error.hidden = !result.error
    registers.hidden = !result.registers?.length
    document.querySelector('#register-values').textContent = (result.registers ?? [])
      .map(register => `${register.bank} · ${register.name}: ${register.hexValue}`).join('\n')
    runStatus.textContent = result.error ? 'Ошибка выполнения.' : 'Выполнение завершено.'
  } catch (cause) {
    error.textContent = cause.message
    error.hidden = false
    runStatus.textContent = 'Не удалось выполнить программу.'
  } finally {
    for (const field of form.elements) field.disabled = false
  }
})
