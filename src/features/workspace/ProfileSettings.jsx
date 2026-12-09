import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../components/Icons.jsx'
import { confirmChange, successConfirmation } from '../../lib/feedback.js'
import './profile-settings.css'

const profileDate = new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeZone:'Asia/Manila'})

function ProfileDetails({ account, saveProfile }) {
  const [busy, setBusy] = useState(false)
  const [edited, setEdited] = useState(false)
  const [error, setError] = useState('')
  const values = { fullName:account.fullName || '', employeeNo:account.employeeNo || '', email:account.email }

  function onInput(event) {
    const fields = new FormData(event.currentTarget)
    setEdited(Object.entries(values).some(([name,value]) => fields.get(name) !== value))
    setError('')
  }

  async function submit(event) {
    event.preventDefault()
    if (busy || !edited) return
    const form = event.currentTarget
    setBusy(true)
    setError('')
    try {
      const saved = await saveProfile(Object.fromEntries(new FormData(form)))
      for (const key of Object.keys(values)) form.elements[key].value = saved[key] || ''
      setEdited(false)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <form className="profile-card" aria-labelledby="personal-heading" onSubmit={submit} onInput={onInput}
    onReset={() => { setEdited(false); setError('') }}>
    <h2 id="personal-heading"><Icon name="profile" size={20}/>Personal details</h2>
    <label className="ws-field"><span>Full name</span>
      <input name="fullName" autoComplete="name" defaultValue={values.fullName} readOnly={busy} maxLength={160} required/>
    </label>
    <label className="ws-field"><span>College ID (optional)</span>
      <input name="employeeNo" defaultValue={values.employeeNo} readOnly={busy} maxLength={600}/>
    </label>
    <label className="ws-field"><span>Recovery email</span>
      <input name="email" type="email" autoComplete="email" defaultValue={values.email} readOnly={busy} maxLength={254}
        aria-describedby="profile-email-note" required/>
    </label>
    <p id="profile-email-note" className="profile-help">Use an address you can access for password recovery.</p>
    {error && <p className="ws-error" role="alert">{error}</p>}
    <div className="profile-actions">
      <button type="submit" className="ws-btn primary" disabled={busy || !edited}><Icon name="check" size={17}/>{busy ? 'Saving…' : 'Save profile'}</button>
      <button type="reset" className="ws-btn" disabled={busy || !edited}>Discard changes</button>
    </div>
  </form>
}

function ChangePassword({ changePassword }) {
  const passwordForm = useRef(null)
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const clear = () => { passwordForm.current?.reset(); setVisible(false) }
    window.addEventListener('pagehide',clear)
    return () => window.removeEventListener('pagehide',clear)
  },[])

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const credentials = Object.fromEntries(new FormData(form))
    setError('')
    if (credentials.password !== credentials.confirmPassword) {
      setError('Your new passwords do not match.')
      return
    }
    setBusy(true)
    try {
      if (!await confirmChange({
        title:'Change your password?',
        text:'You’ll be signed out on every device and will need to sign in with your new password.',
        button:'Change password',
      })) return
      await changePassword(credentials)
      form.reset()
      setVisible(false)
      await successConfirmation('Password changed','Sign in again with your email or username and new password.')
      window.location.replace('/login')
    } catch (failure) {
      form.elements.currentPassword.value = ''
      setError(failure.message)
      form.elements.currentPassword.focus()
    } finally {
      setBusy(false)
    }
  }

  const inputType = visible ? 'text' : 'password'
  return <form ref={passwordForm} className="profile-card" aria-labelledby="password-heading" onSubmit={submit} onInput={() => setError('')} autoComplete="off">
    <h2 id="password-heading"><Icon name="lock" size={20}/>Sign-in security</h2>
    <label className="ws-field"><span>Current password</span>
      <input name="currentPassword" type={inputType} autoComplete="current-password" required maxLength={256} readOnly={busy}/>
    </label>
    <label className="ws-field"><span>New password</span>
      <input name="password" type={inputType} autoComplete="new-password" required minLength={6} maxLength={256}
        readOnly={busy} aria-describedby="profile-password-note"/>
    </label>
    <label className="ws-field"><span>Confirm new password</span>
      <input name="confirmPassword" type={inputType} autoComplete="new-password" required minLength={6} maxLength={256} readOnly={busy}/>
    </label>
    <p id="profile-password-note" className="profile-help">Use at least 6 characters. Changing your password signs out all devices.</p>
    {error && <p className="ws-error" role="alert">{error}</p>}
    <div className="profile-actions">
      <button type="submit" className="ws-btn primary" disabled={busy}><Icon name="lock" size={16}/>{busy ? 'Working…' : 'Change password'}</button>
      <button type="button" className="ws-btn" disabled={busy} onClick={() => setVisible(!visible)}>
        <Icon name={visible ? 'eye-off' : 'eye'} size={17}/>{visible ? 'Hide passwords' : 'Show passwords'}
      </button>
    </div>
  </form>
}

export function ProfileSettings({ account, roleLabel, saveProfile, changePassword, signOut }) {
  return <div className="profile-settings">
    <section className="profile-card profile-overview" aria-label="Account overview">
      <div className="profile-identity">
        <span className="profile-identity-icon"><Icon name="profile" size={26}/></span>
        <div><h2>{account.fullName || account.username}</h2><p>{account.email}</p></div>
        <span className="ws-status" data-status="Active">{roleLabel}</span>
      </div>
      <dl className="profile-facts">
        <div><dt>Sign-in username</dt><dd>{account.username}</dd></div>
        {account.createdAt && <div><dt>Account created</dt><dd>{profileDate.format(new Date(account.createdAt))}</dd></div>}
        {account.passwordChangedAt && <div><dt>Password last changed</dt><dd>{profileDate.format(new Date(account.passwordChangedAt))}</dd></div>}
      </dl>
    </section>
    <div className="profile-forms">
      <ProfileDetails account={account} saveProfile={saveProfile}/>
      <ChangePassword changePassword={changePassword}/>
    </div>
    <section className="profile-card profile-session" aria-labelledby="profile-session-heading">
      <div><h2 id="profile-session-heading"><Icon name="logout" size={20}/>Current session</h2>
        <p className="profile-help">End your session on this device.</p>
      </div>
      <button type="button" className="ws-btn" onClick={() => signOut()}><Icon name="logout" size={18}/>Sign out</button>
    </section>
  </div>
}
