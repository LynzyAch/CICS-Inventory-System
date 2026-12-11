import { useEffect, useRef, useState } from 'react'
import { AccessInput } from './AccountAccessForm.jsx'
import './sign-in.css'

const codePattern = /^[a-f0-9]{64}$/

function invitationCode(input) {
  const text = input.trim()
  if (codePattern.test(text)) return text
  try {
    const link = new URL(text)
    const code = new URLSearchParams(link.hash.slice(1)).get('invite')
    if (link.origin === window.location.origin && link.pathname === '/login' && codePattern.test(code || '')) return code
  } catch {
    return ''
  }
  return ''
}

export function AdminInvitationForm({ fromLink = false, recovery = false }) {
  const [token,setToken] = useState(() => fromLink ? new URLSearchParams(location.hash.slice(1)).get('invite') || '' : '')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [success,setSuccess] = useState('')
  const form = useRef(null)

  useEffect(() => {
    if (fromLink && new URLSearchParams(location.hash.slice(1)).has('invite')) {
      history.replaceState(history.state,'',location.pathname + location.search)
    }
    const clear = () => {
      form.current?.reset()
      setToken('')
      setBusy(false)
      setError('')
      setSuccess('')
    }
    window.addEventListener('pagehide',clear)
    return () => window.removeEventListener('pagehide',clear)
  },[fromLink])

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    const code = codePattern.test(token) ? token : invitationCode(String(fields.invitation || ''))
    if (!code) {
      setError('Enter a valid Stockroom invitation link or code.')
      return
    }
    if (fields.password !== fields.confirmPassword) {
      setError('Your passwords do not match.')
      return
    }
    setError('')
    setBusy(true)
    try {
      const response = await fetch('/api/auth/admin-invitations/redeem',{
        method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',
        body:JSON.stringify({ email:fields.email,username:fields.username,code,password:fields.password,confirmPassword:fields.confirmPassword }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Could not complete the Admin invitation.')
      form.current?.reset()
      setToken('')
      setSuccess(result.message)
    } catch (failure) {
      setError(failure.message || 'Could not complete the Admin invitation.')
    } finally {
      setBusy(false)
    }
  }

  if (success) return <p className="auth-detected-role auth-result" role="status">{success}</p>
  return <form className="auth-form" ref={form} method="post" autoComplete="off" onSubmit={submit}>
    <fieldset disabled={busy} className="access-fields">
      {!codePattern.test(token) && <AccessInput name="invitation" label="Invitation link or code" type="password" maxLength={512}/>}
      <AccessInput name="email" label="Invited email" type="email" maxLength={254}/>
      {!recovery && <AccessInput name="username" label="Username (for a new account)" minLength={3} maxLength={40} required={false}
        pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{2,39}" autoCapitalize="none" spellCheck={false}/>}
      <AccessInput name="password" label="New password" type="password" minLength={12} maxLength={256} placeholder="At least 12 characters" autoComplete="new-password"/>
      <AccessInput name="confirmPassword" label="Re-enter password" type="password" minLength={12} maxLength={256} autoComplete="new-password"/>
    </fieldset>
    {error && <p className="auth-error" role="alert">{error}</p>}
    <button type="submit" disabled={busy} className="button button-primary auth-submit">
      {busy && <span className="spinner" aria-hidden="true"/>}
      {busy ? 'Saving…' : recovery ? 'Save new password' : 'Complete Admin invitation'}
    </button>
  </form>
}
