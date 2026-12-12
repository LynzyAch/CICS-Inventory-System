import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../components/Icons.jsx'
import { sendSupportEmail } from '../../lib/support-email.js'

export const accessCopy = {
  login: ['Sign in to Stockroom.', 'Enter your email or username and password to access your workspace.'],
  register: ['Create an account', 'An Admin will review your registration and assign your role.'],
  forgot: ['Forgot password?', 'Send the Admin your registered email and a short reason for requesting access.'],
  reset: ['Reset your password', 'Enter the recovery code your Admin sent to your registered email.'],
  'admin-invite': ['Admin invitation', 'Use your private invitation to create an Admin account or recover access.'],
}

export function accessLink(mode) {
  const query = new URLSearchParams(location.search)
  if (mode === 'login') query.delete('mode')
  else query.set('mode', mode)
  return '/login' + (query.size ? '?' + query : '')
}

export function AccessInput({ name, label, type = 'text', reveal = false, ...props }) {
  const [visible,setVisible] = useState(false)
  const inputId = 'access-' + name
  return <div className="auth-field">
    <label htmlFor={inputId}>{label}</label>
    <div className="auth-input-wrap">
      <input id={inputId} name={name} type={visible ? 'text' : type} autoComplete="off"
        autoCapitalize={reveal ? 'none' : undefined} spellCheck={reveal ? false : undefined} required {...props}/>
      {reveal && <button className="auth-password-toggle" type="button" aria-controls={inputId}
        aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()} onClick={() => setVisible(!visible)}>
        <Icon name={visible ? 'eye-off' : 'eye'} size={20}/>
      </button>}
    </div>
  </div>
}

export function AccountAccessForm({ mode }) {
  const form = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  useEffect(() => {
    const clear = () => { form.current?.reset(); setError(''); setSuccess('') }
    window.addEventListener('pagehide', clear)
    return () => window.removeEventListener('pagehide', clear)
  }, [])

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    setError('')
    if (fields.password !== fields.confirmPassword) {
      setError('Your passwords do not match.')
      return
    }
    setBusy(true)
    try {
      let message
      if (mode === 'forgot') {
        await sendSupportEmail('recovery', fields)
        message = 'Request sent. Check your registered inbox for the Admin’s reply.'
      } else {
        const response = await fetch('/api/auth/' + (mode === 'register' ? 'register' : 'reset-password'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields),
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.message || 'Could not complete the request.')
        message = result.message
      }
      form.current.reset()
      setSuccess(message)
    } catch (failure) {
      setError(failure.message || 'Could not submit your request. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (success) return <p className="auth-detected-role auth-result" role="status">{success}</p>
  return <form ref={form} className="auth-form" method="post" autoComplete="off" onSubmit={submit}>
    <fieldset disabled={busy} className="access-fields">
      <AccessInput name="email" label="Email" type="email" maxLength={254} />
      {mode === 'register' && <AccessInput name="username" label="Username" minLength={3} maxLength={40}
        pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{2,39}" title="3–40 letters, numbers, periods, underscores or hyphens. Start with a letter or number." autoCapitalize="none" spellCheck={false} />}
      {mode === 'reset' && <AccessInput name="code" label="Recovery code" minLength={32} maxLength={32} autoCapitalize="none" spellCheck={false} />}
      {mode === 'forgot' ? <div className="auth-field"><label htmlFor="access-reason">Reason</label>
        <textarea id="access-reason" name="reason" rows={4} maxLength={2000} required placeholder="Describe the issue. Leave out passwords and recovery codes." />
      </div> : <>
        <AccessInput name="password" type="password" reveal={mode === 'register'} label={mode === 'register' ? 'Create password' : 'New password'} minLength={6} maxLength={256} placeholder="At least 6 characters" />
        <AccessInput name="confirmPassword" type="password" reveal={mode === 'register'} label="Confirm password" minLength={6} maxLength={256} />
      </>}
    </fieldset>
    {error && <p className="auth-error" role="alert">{error}</p>}
    <button type="submit" disabled={busy} className="button button-primary auth-submit">
      {busy && <span className="spinner" aria-hidden="true" />}
      {mode === 'register' ? 'Register' : mode === 'forgot' ? 'Send recovery request' : 'Save new password'}
    </button>
  </form>
}
