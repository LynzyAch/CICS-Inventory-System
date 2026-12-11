import { useEffect, useRef, useState } from 'react'
import { Brand } from '../../components/Brand.jsx'
import { Icon } from '../../components/Icons.jsx'
import { AccessInput } from '../auth/AccountAccessForm.jsx'
import '../auth/sign-in.css'

const tapInterval = 700

function AdminInvitationIssuer() {
  const [access,setAccess] = useState('checking')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [link,setLink] = useState('')
  const [copyMessage,setCopyMessage] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/auth/session',{ cache:'no-store',signal:controller.signal })
      .then(response => {
        if (!response.ok) throw new Error()
        return response.json()
      })
      .then(({ user }) => setAccess(user?.role === 'admin' ? 'admin' : 'restricted'))
      .catch(() => { if (!controller.signal.aborted) setAccess('unavailable') })
    return () => controller.abort()
  },[])

  async function generate(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setLink('')
    setError('')
    setCopyMessage('')
    const { email } = Object.fromEntries(new FormData(event.currentTarget))
    try {
      const response = await fetch('/api/auth/admin-invitations/issue',{
        method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({ email }),
      })
      if (response.status === 401 || response.status === 403) {
        setAccess('restricted')
        return
      }
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Could not generate an invitation.')
      setLink(new URL(result.path,location.origin).href)
    } catch (failure) {
      setError(failure.message || 'Could not generate an invitation.')
    } finally {
      setBusy(false)
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link)
      setCopyMessage('Invitation link copied.')
    } catch {
      setCopyMessage('Select and copy the invitation link.')
    }
  }

  if (access === 'checking') return <p className="footer-invitation-note" role="status">Checking Admin access…</p>
  if (access === 'unavailable') return <p className="footer-invitation-note" role="alert">Could not check Admin access. Close this window and try again.</p>
  if (access === 'restricted') return <div className="footer-invitation-note">
    <p>Sign in as an Admin to generate an invitation. Then tap the footer logo three times.</p>
    <a className="button button-primary" href="/login?switch=1&next=admin-invitation">Sign in as Admin</a>
  </div>

  return <>
    <form className="auth-form" onSubmit={generate} method="post" autoComplete="off">
      <AccessInput name="email" label="Invitee email" type="email" maxLength={254} readOnly={busy}/>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button className="button button-primary auth-submit" type="submit" disabled={busy}>
        {busy && <span className="spinner" aria-hidden="true"/>}
        {busy ? 'Generating…' : 'Generate invitation link'}
      </button>
    </form>
    {link && <section className="footer-invitation-result" aria-label="Generated invitation">
      <p role="status">Invitation ready. It works once and expires in 30 minutes.</p>
      <AccessInput name="generated-invitation" label="Invitation link" value={link} readOnly/>
      <div className="footer-invitation-actions">
        <button className="button" type="button" onClick={copyLink}>Copy link</button>
        <a className="button button-primary" href={link}>Open invitation link</a>
      </div>
      {copyMessage && <p role="status">{copyMessage}</p>}
    </section>}
  </>
}

export function FooterAdminInvitation() {
  const dialog = useRef(null)
  const taps = useRef(0)
  const timer = useRef(null)
  const [open,setOpen] = useState(false)

  useEffect(() => () => clearTimeout(timer.current),[])

  function onTap(event) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    clearTimeout(timer.current)
    taps.current += 1
    if (taps.current === 3) {
      taps.current = 0
      setOpen(true)
      dialog.current.showModal()
      return
    }
    timer.current = setTimeout(() => {
      taps.current = 0
      if (location.hash !== '#top') location.hash = 'top'
      else document.getElementById('top')?.scrollIntoView()
    },tapInterval)
  }

  return <>
    <Brand href="#top" className="footer-admin-trigger" onClick={onTap}/>
    <dialog className="admin-invitation-dialog" ref={dialog} aria-labelledby="footer-invitation-title" onClose={() => setOpen(false)}>
      <header>
        <h2 id="footer-invitation-title">Admin invitation</h2>
        <button type="button" aria-label="Close Admin invitation" onClick={() => dialog.current.close()}><Icon name="close" size={20}/></button>
      </header>
      {open && <AdminInvitationIssuer/>}
    </dialog>
  </>
}
