const authApi = 'https://auth.riscvcourse.ru/api'
const accountActions = document.querySelector('#account-actions')
const signOut = document.querySelector('#sign-out')
const signOutError = document.querySelector('#sign-out-error')
const guestActions = document.querySelector('#guest-actions')
const learningLink = document.querySelector('#learning-link')
const restrictedLinks = document.querySelectorAll('.section-nav [data-audience]')

function showAccount(signedIn, teacher = false) {
  accountActions.hidden = !signedIn
  guestActions.hidden = signedIn
  learningLink.hidden = !signedIn || teacher
  for (const link of restrictedLinks) {
    link.hidden = !signedIn || (link.dataset.audience === 'teacher' && !teacher)
  }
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
