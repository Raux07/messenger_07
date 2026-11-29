// Sign in and create account. Talks to the server, then opens the messenger.
// A link from a notification looks like index.html?chat=Mira: after signing in, that chat opens.
const wanted = new URLSearchParams(location.search).get('chat')
const messengerUrl = () => 'chat.html' + (wanted ? '?chat=' + encodeURIComponent(wanted) : '')

// Already signed in (stay signed in): go straight to the messenger.
if (RMSession.token()) location.replace(messengerUrl())

const signinForm = document.querySelector('.form-signin')
const signupForm = document.querySelector('.form-signup')

const MISMATCH = 'Passwords don’t match. Check both fields and try again.'

const setError = (form, text) => {
  form.querySelector('.form-error').textContent = text
}

const send = async (form, url) => {
  const button = form.querySelector('.login-submit')
  setError(form, '')
  button.disabled = true

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: form.elements.username.value.trim(),
        password: form.elements.password.value
      })
    })
    const data = await res.json().catch(() => ({}))

    if (!res.ok) {
      setError(form, data.error || 'Something went wrong. Try again.')
      return
    }

    RMSession.set(data.token, data.username, form.elements.remember.checked)
    location.replace(messengerUrl())
  } catch (e) {
    setError(form, 'Cannot reach the server. Check that it is running.')
  } finally {
    button.disabled = false
  }
}

// ----- Sign in -----
signinForm.addEventListener('submit', (e) => {
  e.preventDefault()
  send(signinForm, '/api/login')
})

// ----- Create account: passwords must match first -----
const passwordInput = signupForm.querySelector('#su-password')
const confirmInput = signupForm.querySelector('#su-confirm')

const showMismatch = (bad) => {
  setError(signupForm, bad ? MISMATCH : '')
  confirmInput.setAttribute('aria-invalid', bad ? 'true' : 'false')
}

signupForm.addEventListener('submit', (e) => {
  e.preventDefault()
  if (passwordInput.value !== confirmInput.value) {
    showMismatch(true)
    confirmInput.focus()
    return
  }
  send(signupForm, '/api/register')
})

confirmInput.addEventListener('input', () => {
  showMismatch(confirmInput.value !== '' && passwordInput.value !== confirmInput.value)
})

passwordInput.addEventListener('input', () => {
  if (confirmInput.value !== '') {
    showMismatch(passwordInput.value !== confirmInput.value)
  }
})
