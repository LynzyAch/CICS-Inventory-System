import { useEffect, useRef, useState } from 'react'
import { Brand } from '../../components/Brand.jsx'
import { Icon } from '../../components/Icons.jsx'
import { AdminInvitationForm } from '../auth/AdminInvitationForm.jsx'

const tapInterval = 700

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
      {open && <AdminInvitationForm/>}
      <a href="/login?mode=admin-invite">Open invitation page</a>
    </dialog>
  </>
}
