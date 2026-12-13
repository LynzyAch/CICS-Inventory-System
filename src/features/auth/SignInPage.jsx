import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '../../components/Icons.jsx'
import { Brand } from '../../components/Brand.jsx'
import equipmentPhoto from '../../assets/stockroom-equipment-robotics.jpg'
import { AccountAccessForm, accessCopy, accessLink } from './AccountAccessForm.jsx'
import { AdminInvitationForm } from './AdminInvitationForm.jsx'
import './sign-in.css'

const roleLabels = { admin: 'Admin', faculty: 'Faculty', custodian: 'Custodian' }
const roleCheckDelay = 900
const linkTargets = { inventory: '/workspace#inventory', loans: '/workspace#loans', 'admin-invitation': '/#stockroom-footer' }

function sendCredentials(path, credentials, signal) {
  return fetch('/api/auth/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify(credentials),
    signal,
  })
}

function readCredentials(form) {
  return { username: form.elements.username.value.trim(), password: form.elements.password.value }
}

function clearCredentials(form) {
  if (!form) return
  form.elements.username.value = ''
  form.elements.password.value = ''
}

function Spinner() {
  return <span className="spinner" aria-hidden="true" />
}

export default function AuthenticationScreen() {
  const query = new URLSearchParams(window.location.search)
  const next = query.get('next')
  const requested = query.get('mode')
  const switchingAccount = query.get('switch') === '1'
  const mode = Object.hasOwn(accessCopy, requested) ? requested : 'login'
  const destination = Object.hasOwn(linkTargets, next) ? linkTargets[next] : '/workspace'
  const form = useRef(null)
  const roleCheck = useRef(null)
  const [recoveryEmail,setRecoveryEmail] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [role, setRole] = useState('')
  const [checking, setChecking] = useState(false)
  const [roleMessage, setRoleMessage] = useState('')
  const [error, setError] = useState('')

  const cancelRoleCheck = useCallback(() => {
    const pending = roleCheck.current
    if (!pending) return
    clearTimeout(pending.timer)
    pending.controller.abort()
    roleCheck.current = null
  }, [])

  useEffect(() => {
    document.title = accessCopy[mode][0] + ' | Stockroom'
    const session = new AbortController()
    fetch('/api/auth/session', { signal: session.signal })
      .then(response => {
        if (!response.ok) throw new Error()
        return response.json()
      }).then(data => {
        if (session.signal.aborted) return
        if (data.user && mode !== 'admin-invite' && !switchingAccount) {
          cancelRoleCheck()
          clearCredentials(form.current)
          window.location.replace(destination)
        } else if (!data.configured) {
          setError('Sign-in is unavailable. Contact your department administrator.')
        }
      }).catch(() => {
        if (!session.signal.aborted) setError('Could not check your session. Try signing in below.')
      })

    const clearFields = () => {
      cancelRoleCheck()
      clearCredentials(form.current)
    }
    function onPageShow(event) {
      if (!event.persisted) return
      clearFields()
      setVisible(false)
      setBusy(false)
      setChecking(false)
      setRole('')
      setRoleMessage('')
      setError('')
    }
    window.addEventListener('pagehide', clearFields)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      session.abort()
      cancelRoleCheck()
      window.removeEventListener('pagehide', clearFields)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [cancelRoleCheck, destination, mode, switchingAccount])

  function onRequestCode(email) {
    history.replaceState(history.state,'',accessLink('reset'))
    setRecoveryEmail(email)
  }

  function onCredentialsChange() {
    cancelRoleCheck()
    setRole('')
    setChecking(false)
    setRoleMessage('')
    setError('')
    const fields = form.current
    const username = fields.elements.username
    const password = fields.elements.password
    if (!username.validity.valid || !password.validity.valid || busy) return

    const controller = new AbortController()
    const timer = setTimeout(async () => {
      const credentials = readCredentials(fields)
      setChecking(true)
      try {
        const response = await sendCredentials('detect-role', credentials, controller.signal)
        const data = await response.json()
        if (controller.signal.aborted) return
        const current = readCredentials(fields)
        if (current.username !== credentials.username || current.password !== credentials.password) return
        if (response.ok && Object.hasOwn(roleLabels, data.role)) {
          setRole(data.role)
        } else if (response.status === 400 || response.status === 401) {
          setRoleMessage('Check your email or username and password.')
        } else {
          setRoleMessage(data.message || 'Could not check your role. You can still try signing in.')
        }
      } catch {
        if (!controller.signal.aborted) setRoleMessage('Could not check your role. You can still try signing in.')
      } finally {
        if (!controller.signal.aborted) {
          setChecking(false)
          roleCheck.current = null
        }
      }
    }, roleCheckDelay)
    roleCheck.current = { controller, timer }
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const fields = event.currentTarget
    cancelRoleCheck()
    setChecking(false)
    setRoleMessage('')
    setError('')
    setBusy(true)
    try {
      const response = await sendCredentials('login', readCredentials(fields))
      const data = await response.json()
      if (!response.ok) {
        setError(data.message || 'Sign-in is unavailable. Try again.')
        setRole('')
        setBusy(false)
        return
      }
      clearCredentials(fields)
      window.location.replace(destination)
    } catch {
      setRole('')
      setError('Sign-in is unavailable. Try again.')
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <aside className="auth-visual" aria-label="Stockroom">
        <img src={equipmentPhoto} alt="" width="1200" height="900" fetchPriority="high" />
        <div className="auth-visual-content">
          <Brand className="auth-brand" />
          <div className="auth-visual-copy">
            <p className="eyebrow">Department inventory</p>
            <p className="auth-visual-title">Stockroom for<br /><em>CICS.</em></p>
          </div>
        </div>
      </aside>
      <main className="auth-main">
        <header className="auth-topbar"><Brand className="auth-mobile-brand" /></header>
        <section className="auth-content" aria-labelledby="auth-title">
          <div className="auth-heading">
            <div className="auth-key"><Icon name="lock" size={24} /></div>
            <h1 id="auth-title">{accessCopy[mode][0]}</h1>
            <p className="auth-intro">{accessCopy[mode][1]}</p>
          </div>
          {mode === 'login' ? <form ref={form} className="auth-form" onSubmit={submit} autoComplete="off" method="post">
            <div className="auth-field">
              <label htmlFor="auth-username">Email or username</label>
              <div className="auth-input-wrap">
                <Icon name="profile" size={19} />
                <input id="auth-username" name="username" type="text" autoComplete="off" autoCapitalize="none"
                  spellCheck={false} required maxLength={254}
                  placeholder="Enter your email or username" onChange={onCredentialsChange} readOnly={busy} />
              </div>
            </div>
            <div className="auth-field">
              <label htmlFor="auth-password">Password</label>
              <div className="auth-input-wrap">
                <Icon name="lock" size={19} />
                <input id="auth-password" name="password" type={visible ? 'text' : 'password'} autoComplete="off"
                  autoCapitalize="none" spellCheck={false} required maxLength={256} placeholder="Enter your password"
                  onChange={onCredentialsChange} readOnly={busy} />
                <button className="auth-password-toggle" type="button" aria-label={visible ? 'Hide password' : 'Show password'}
                  aria-controls="auth-password" onClick={() => setVisible(!visible)}>
                  <Icon name={visible ? 'eye-off' : 'eye'} size={20} />
                </button>
              </div>
            </div>
            <div className="auth-role-status" role="status">
              {checking && <span className="auth-checking"><Spinner /> Verifying your role…</span>}
              {role && <span className="auth-detected-role"><Icon name="shield" size={20} />
                <span>Assigned role <strong>{roleLabels[role]}</strong></span>
              </span>}
              {roleMessage && <span className="auth-role-note">{roleMessage}</span>}
            </div>
            {error && <p className="auth-error" role="alert"><Icon name="alert" size={18} />{error}</p>}
            <button className="button button-primary auth-submit" type="submit" disabled={busy}>
              {busy ? <><Spinner /> Signing in…</> : <>Sign in <Icon name="arrow" size={18} /></>}
            </button>
          </form> : mode === 'admin-invite'
            ? <AdminInvitationForm recovery={query.get('intent') === 'recovery'}/>
            : <AccountAccessForm mode={mode} recoveryEmail={recoveryEmail} onRequestCode={onRequestCode}/>}
          <nav className="auth-links" aria-label="Account access">
            {mode === 'admin-invite' && <a href="/login?switch=1">Back to sign in</a>}
            {mode !== 'login' && mode !== 'admin-invite' && <a href={accessLink('login')}>Back to sign in</a>}
            {mode === 'login' && <><a href={accessLink('register')}>Sign up</a><a href={accessLink('forgot')}>Forgot password?</a></>}
            {mode === 'forgot' && <a href={accessLink('reset')}>I have a code</a>}
            {mode === 'reset' && <a href={accessLink('forgot')}>Request a new code</a>}
          </nav>
        </section>
        <footer className="auth-help"><a href="/#support">Contact &amp; support</a></footer>
      </main>
    </div>
  )
}
