import { useEffect, useRef, useState } from 'react'
import { AccessInput } from './AccountAccessForm.jsx'

const codePattern = /^[a-f0-9]{64}$/

export function AdminInvitationForm({ recovery = false }) {
  const [code,setCode] = useState(() => new URLSearchParams(location.hash.slice(1)).get('invite') || '')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [success,setSuccess] = useState('')
  const form = useRef(null)

  useEffect(() => {
    if (new URLSearchParams(location.hash.slice(1)).has('invite')) {
      history.replaceState(history.state,'',location.pathname + location.search)
    }
    const clear = () => {
      form.current?.reset()
      setCode('')
      setError('')
      setSuccess('')
    }
    window.addEventListener('pagehide',clear)
    return () => window.removeEventListener('pagehide',clear)
  },[])

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const { username,password,confirmPassword } = Object.fromEntries(new FormData(event.currentTarget))
    if (password !== confirmPassword) {
      setError('Your passwords do not match.')
      return
    }
    setError('')
    setBusy(true)
    try {
      const response = await fetch('/api/auth/admin-invitations/redeem',{
        method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',
        body:JSON.stringify({ code,username,password,confirmPassword }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Could not complete the Admin invitation.')
      form.current?.reset()
      setCode('')
      setSuccess(result.message)
    } catch (failure) {
      setError(failure.message || 'Could not complete the Admin invitation.')
    } finally {
      setBusy(false)
    }
  }

  if (success) return <p className="auth-detected-role auth-result" role="status">{success}</p>
  if (!codePattern.test(code)) return <p className="auth-error" role="alert">Open your private invitation link to continue.</p>

  return <form className="auth-form" ref={form} method="post" autoComplete="off" onSubmit={submit}>
    <fieldset disabled={busy} className="access-fields">
      {!recovery && <AccessInput name="username" label="Username" minLength={3} maxLength={40}
        pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{2,39}" autoCapitalize="none" spellCheck={false}/>}
      <AccessInput name="password" label={recovery ? 'New password' : 'Create password'} type="password" minLength={12} maxLength={256}
        placeholder="At least 12 characters" autoComplete="new-password"/>
      <AccessInput name="confirmPassword" label="Confirm password" type="password" minLength={12} maxLength={256} autoComplete="new-password"/>
    </fieldset>
    {error && <p className="auth-error" role="alert">{error}</p>}
    <button type="submit" disabled={busy} className="button button-primary auth-submit">
      {busy && <span className="spinner" aria-hidden="true"/>}
      {busy ? 'Saving…' : recovery ? 'Save new password' : 'Create Admin account'}
    </button>
  </form>
}
