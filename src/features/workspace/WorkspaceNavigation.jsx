import { useCallback, useEffect, useRef, useState } from 'react'
import { Brand } from '../../components/Brand.jsx'
import { Icon } from '../../components/Icons.jsx'

const mobileNavigation = '(max-width: 900px), (max-width: 950px) and (max-height: 480px)'

const dateFormat = new Intl.DateTimeFormat('en-PH', { dateStyle:'medium', timeZone:'Asia/Manila' })
const timeFormat = new Intl.DateTimeFormat('en-PH', { hour:'numeric', minute:'2-digit', hour12:true, timeZone:'Asia/Manila' })
const currentMinute = () => Math.floor(Date.now() / 60000) * 60000

function WorkspaceClock() {
  const [minute,setMinute] = useState(currentMinute)
  useEffect(() => {
    const update = () => setMinute(currentMinute())
    const timer = window.setInterval(update,1000)
    window.addEventListener('focus',update)
    return () => { window.clearInterval(timer); window.removeEventListener('focus',update) }
  },[])
  return <time className="ws-clock" dateTime={new Date(minute).toISOString()} title="Philippine time (UTC+8)">
    <Icon name="clock" size={19}/>
    <span><strong>{timeFormat.format(minute).toUpperCase()} <small>PHT</small></strong><span>{dateFormat.format(minute)}</span></span>
  </time>
}

function AccountInitial({ account }) {
  const initial = account.username?.trim().charAt(0).toUpperCase()
  return <span className="profile-icon" aria-hidden="true">{initial || <Icon name="profile" size={18}/>}</span>
}

function TopProfile({ account, roleLabel, signOut, current, hasProfile }) {
  const menu = useRef(null)
  const summary = useRef(null)
  useEffect(() => {
    const outside = event => {
      if (menu.current?.open && !menu.current.contains(event.target)) menu.current.open = false
    }
    document.addEventListener('pointerdown',outside)
    return () => document.removeEventListener('pointerdown',outside)
  },[])

  function closeProfile(restoreFocus = false) {
    menu.current.open = false
    if (restoreFocus) summary.current.focus()
  }

  return <details className="ws-top-profile" ref={menu} onKeyDown={event => {
    if (event.key === 'Escape' && menu.current.open) { event.stopPropagation(); closeProfile(true) }
  }}>
    <summary ref={summary} aria-label={'Account menu for ' + (account.username || roleLabel)}><AccountInitial account={account}/></summary>
    <div className="ws-profile-menu">
      <div className="ws-profile-menu-identity">
        <strong>{account.username || account.fullName}</strong><span>{roleLabel}</span><small>{account.email}</small>
      </div>
      {hasProfile && <a href="#profile" aria-current={current === 'profile' ? 'page' : undefined} onClick={() => closeProfile()}>
        <Icon name="profile" size={17}/>Profile settings
      </a>}
      <button type="button" onClick={() => { closeProfile(true); void signOut() }}><Icon name="logout" size={17}/>Sign out</button>
    </div>
  </details>
}

function WorkspaceLinks({ groups, current, onNavigate }) {
  return (
    <nav className="ws-nav" aria-label="Workspace">
      {groups.map(({ title, links }) => (
        <div className="ws-nav-group" key={title || links[0].key} role={title ? 'group' : undefined} aria-label={title}>
          {title && <p className="ws-nav-heading" aria-hidden="true">{title}</p>}
          {links.map(({ key, label, icon, badge }) => (
            <a key={key} href={'#' + key} aria-current={current === key ? 'page' : undefined} onClick={onNavigate}>
              <Icon name={icon} size={19} />{label}
              {badge > 0 && <span className="ws-nav-count" aria-label={badge + ' unread'}>{badge}</span>}
            </a>
          ))}
        </div>
      ))}
    </nav>
  )
}

function AccountSummary({ account, roleLabel, signOut }) {
  return (
    <div className="ws-profile">
      <AccountInitial account={account}/>
      <div><strong>{account.fullName || roleLabel}</strong><small>{account.email}</small></div>
      <button type="button" onClick={() => signOut()} aria-label="Sign out" title="Sign out"><Icon name="logout" size={19} /></button>
    </div>
  )
}

export function WorkspaceNavigation({ account, roleLabel, groups, current, signOut }) {
  const drawer = useRef(null)
  const slide = useRef(null)
  const [open, setOpen] = useState(false)

  const closeMenu = useCallback((focusMain = false) => {
    const panel = drawer.current
    if (!panel?.open || slide.current) return
    function finish() {
      if (panel.open) panel.close()
      delete panel.dataset.closing
      if (focusMain) document.getElementById('workspace-main')?.focus()
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || typeof panel.animate !== 'function') {
      finish()
      return
    }
    const start = getComputedStyle(panel).transform
    panel.dataset.closing = 'true'
    const animation = panel.animate([{ transform:start }, { transform:'translateX(-100%)' }], {
      duration:230, easing:'cubic-bezier(.4,0,.6,1)', fill:'forwards',
    })
    slide.current = animation
    void animation.finished.then(() => {
      if (slide.current === animation) finish()
    }, () => {}).finally(() => {
      if (slide.current === animation) slide.current = null
      animation.cancel()
    })
  }, [])

  useEffect(() => {
    const media = matchMedia(mobileNavigation)
    const closeOnDesktop = event => { if (!event.matches) drawer.current?.close() }
    const navigate = () => closeMenu(true)
    media.addEventListener('change', closeOnDesktop)
    window.addEventListener('hashchange', navigate)
    return () => {
      media.removeEventListener('change', closeOnDesktop)
      window.removeEventListener('hashchange', navigate)
      slide.current?.cancel()
    }
  }, [closeMenu])

  function openMenu() {
    drawer.current.showModal()
    setOpen(true)
  }

  async function signOutFromDrawer() {
    await signOut(drawer.current)
    if (!matchMedia(mobileNavigation).matches) drawer.current?.close()
    setOpen(Boolean(drawer.current?.open))
  }

  function navigateFromDrawer(event) {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) closeMenu(true)
  }

  function onDrawerClose(event) {
    const panel = event.currentTarget
    slide.current?.cancel()
    slide.current = null
    delete panel.dataset.closing
    setOpen(panel.open)
  }

  return (
    <>
      <aside className="ws-sidebar">
        <Brand />
        {account && <>
          <WorkspaceLinks groups={groups} current={current} />
          <AccountSummary account={account} roleLabel={roleLabel} signOut={signOut} />
        </>}
      </aside>
      <header className="ws-topbar">
        <div className="ws-topbar-navigation">
          {account && <button type="button" className="ws-menu-button" aria-label="Menu" aria-expanded={open}
            aria-controls="workspace-drawer" onClick={openMenu}>
            <Icon name="menu" size={20}/><span>Menu</span>
          </button>}
          <Brand/>
        </div>
        <div className="ws-topbar-tools">
          <WorkspaceClock/>
          {account && <TopProfile account={account} roleLabel={roleLabel} current={current} signOut={signOut} hasProfile={groups.some(group => group.links.some(link => link.key === 'profile'))}/>}
        </div>
      </header>
      {account && <dialog id="workspace-drawer" className="side-drawer ws-drawer" ref={drawer} aria-label="Workspace menu"
        onClose={onDrawerClose} onCancel={event => { event.preventDefault(); closeMenu() }}
        onClick={event => { if (event.target === event.currentTarget) closeMenu() }}>
        <div className="ws-drawer-content">
          <header><Brand /><button type="button" autoFocus className="ws-drawer-close" aria-label="Close menu" onClick={() => closeMenu()}>
            <Icon name="close" size={22} />
          </button></header>
          <WorkspaceLinks groups={groups} current={current} onNavigate={navigateFromDrawer} />
          <AccountSummary account={account} roleLabel={roleLabel} signOut={signOutFromDrawer} />
        </div>
      </dialog>}
    </>
  )
}
