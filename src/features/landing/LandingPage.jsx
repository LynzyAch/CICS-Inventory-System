import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../components/Icons.jsx'
import { Brand } from '../../components/Brand.jsx'
import { FooterAdminInvitation } from './FooterAdminInvitation.jsx'
import heroPhoto from '../../assets/stockroom-equipment-robotics.jpg'
import { audiences, categories, faqs, features, institution, navigation, sampleActivity, sampleStats } from './landing-content.js'
import { sendSupportEmail } from '../../lib/support-email.js'
import './landing.css'

function Header() {
  const [menuOpen, setMenuOpen] = useState(false)
  const drawer = useRef(null)

  useEffect(() => {
    const desktop = matchMedia('(min-width: 821px)')
    const closeOnDesktop = event => { if (event.matches) drawer.current?.close() }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [])

  function openMenu() {
    drawer.current.showModal()
    setMenuOpen(true)
  }

  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Brand href="#top" />
        <button className="menu-toggle" type="button" aria-label="Open menu" aria-expanded={menuOpen} aria-controls="site-drawer" onClick={openMenu}>
          <Icon name="menu" />
        </button>
        <nav className="site-nav" aria-label="Main navigation">
          <div className="nav-links">
            {navigation.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
          </div>
          <a className="button button-header" href="/login">Log In <Icon name="arrow" size={16}/></a>
        </nav>
      </div>
      <dialog id="site-drawer" className="side-drawer site-drawer" aria-label="Site menu" ref={drawer} onClose={() => setMenuOpen(false)}
        onClick={event => { if (event.target === event.currentTarget) drawer.current.close() }}>
        <div className="site-drawer-content">
          <header><Brand href="#top" /><button type="button" autoFocus aria-label="Close menu" onClick={() => drawer.current.close()}><Icon name="close" /></button></header>
          <nav aria-label="Main navigation" onClick={event => { if (event.target.closest('a')) drawer.current.close() }}>
            {navigation.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
            <a className="button button-header" href="/login">Log In <Icon name="arrow" size={16}/></a>
          </nav>
        </div>
      </dialog>
    </header>
  )
}

function DashboardPreview() {
  const [total, ...statuses] = sampleStats
  return (
    <figure className="hero-visual dashboard-preview" aria-labelledby="preview-title">
      <figcaption className="preview-header">
        <span><Icon name="dashboard" size={19} /><strong id="preview-title">Stockroom dashboard</strong></span>
        <small>Sample data</small>
      </figcaption>
      <div className="preview-body">
        <div className="preview-chart">
          <div className="preview-total"><strong>{total.value}</strong><span>Tracked items</span></div>
          <ul>
            {statuses.map(({ label, value, tone }) => (
              <li key={tone} data-summary-tone={tone}>
                <span>{label}</span><strong>{value}</strong>
                <span className="preview-track" aria-hidden="true"><i style={{ width: (value / total.value * 100) + '%' }} /></span>
              </li>
            ))}
          </ul>
        </div>
        <div className="preview-photo">
          <img src={heroPhoto} alt="" width="1200" height="900" fetchPriority="high" />
        </div>
      </div>
    </figure>
  )
}

function Hero() {
  return (
    <div className="hero-band">
      <section className="shell hero" aria-labelledby="hero-title">
        <div className="hero-content">
          <p className="eyebrow hero-eyebrow"><span /> CICS department inventory</p>
          <h1 id="hero-title">Track every item.<br /><em>Know where it is.</em></h1>
          <p className="hero-description">Track equipment, lab tools, and supplies in one place.</p>
          <div className="hero-actions">
            <a className="button button-primary" href="/login">Log In <Icon name="arrow" size={18} /></a>
            <a className="button button-outline" href="/login?next=inventory"><Icon name="box" size={17} /> View Inventory</a>
          </div>
        </div>
        <DashboardPreview />
      </section>
    </div>
  )
}

function Features() {
  return (
    <section className="section features-section" id="features" aria-labelledby="features-title">
      <div className="shell">
        <div className="section-heading" data-reveal>
          <p className="eyebrow">Key features</p>
          <h2 id="features-title">A clear view of every item.</h2>
        </div>
        <div className="feature-grid">
          {features.map(({ icon, tone, title, text }) => (
            <article className="feature-card" data-tone={tone} data-reveal key={title}>
              <div className="feature-art" aria-hidden="true">
                <span className="feature-orbit" /><span className="feature-symbol"><Icon name={icon} size={36} /></span>
                <span className="feature-signals"><i /><i /><i /></span>
              </div>
              <div className="feature-copy"><h3>{title}</h3><p>{text}</p></div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

function Categories() {
  return (
    <section className="section catalog-section" id="categories" aria-labelledby="categories-title">
      <div className="shell">
        <div className="section-heading" data-reveal>
          <h2 id="categories-title">Item categories</h2>
        </div>
        <div className="category-grid">
          {categories.map(({ icon, title, text }) => (
            <article className="about-card" data-reveal key={title}>
              <span className="feature-icon"><Icon name={icon} size={22} /></span>
              <h3>{title}</h3><p>{text}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

function Audiences() {
  return (
    <section className="section about-section" id="about" aria-labelledby="about-title">
      <div className="shell about-layout">
        <div className="section-heading" data-reveal><h2 id="about-title">Who it’s for</h2></div>
        <div className="role-cards">
          {audiences.map(({ name, icon, summary }) => (
            <article className="about-card" data-reveal key={name}>
              <span className="feature-icon"><Icon name={icon} size={22} /></span>
              <h3>{name}</h3><p>{summary}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

function Activity() {
  return (
    <section className="section activity-section" id="activity" aria-labelledby="activity-title">
      <div className="shell activity-layout">
        <div className="section-heading" data-reveal>
          <p className="eyebrow">Sample feed</p>
          <h2 id="activity-title">Recent activity</h2>
          <p>See how loans, returns, and low-stock flags appear in Stockroom.</p>
        </div>
        <ul className="activity-list" data-reveal>
          {sampleActivity.map(({ item, detail, status, icon, tone }) => (
            <li key={item} data-summary-tone={tone}>
              <span className="activity-icon"><Icon name={icon} size={20} /></span>
              <div><strong>{item}</strong><p>{detail}</p></div>
              <span className="activity-status">{status}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function FAQ() {
  const [expanded, setExpanded] = useState(null)
  return (
    <section className="section faq-section" id="faq" aria-labelledby="faq-title">
      <div className="shell faq-layout">
        <div className="section-heading" data-reveal>
          <h2 id="faq-title">Borrowing policy &amp; FAQ</h2>
        </div>
        <div className="faq-list" data-reveal>
          {faqs.map(({ question, answer }, index) => {
            const open = expanded === index
            const trigger = 'faq-question-' + index
            const panel = 'faq-answer-' + index
            return (
              <div className="faq-item" key={question} data-open={open}>
                <h3><button id={trigger} type="button" aria-expanded={open} aria-controls={panel}
                  onClick={() => setExpanded(open ? null : index)}>
                  {question}<Icon name="plus" size={19} />
                </button></h3>
                <div className="faq-answer" id={panel} role="region" aria-labelledby={trigger} aria-hidden={!open} inert={!open}>
                  <div><p>{answer}</p></div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function Support() {
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  async function submit(event) {
    event.preventDefault()
    if (sending) return
    const form = event.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    setSending(true)
    setSent(false)
    setError('')
    try {
      await sendSupportEmail('contact', fields)
      form.reset()
      setSent(true)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="section support-section" id="support" aria-labelledby="support-title">
      <div className="shell support-layout">
        <div className="section-heading" data-reveal>
          <h2 id="support-title">Contact &amp; support</h2>
          <p>Write to the department about an item or loan. For account recovery, use <a href="/login?mode=forgot">Forgot password</a>.</p>
        </div>
        <form className="contact-card" aria-labelledby="support-title" data-reveal onSubmit={submit} onChange={() => { setSent(false); setError('') }}>
          <label>Your name<input name="name" autoComplete="name" maxLength={160} required readOnly={sending} /></label>
          <label>Your email<input name="email" type="email" autoComplete="email" maxLength={254} required readOnly={sending} /></label>
          <label>Subject<input type="text" name="subject" readOnly={sending} maxLength={160} placeholder="e.g. Missing cable for the robotic arm kit" required /></label>
          <label>Message<textarea name="message" rows={5} readOnly={sending} maxLength={4000} placeholder="Describe the issue and include the product ID if available." required /></label>
          <div className="contact-submit">
            <button className="button button-primary" type="submit" disabled={sending}><Icon name="mail" size={17} />{sending ? 'Sending…' : 'Send message'}</button>
            <p role="status">{sent ? 'Message sent. The department can reply to your email.' : ''}</p>
            {error && <p role="alert">{error}</p>}
          </div>
        </form>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="site-footer" id="stockroom-footer">
      <div className="shell footer-inner">
        <div>
          <FooterAdminInvitation/>
          <p><a href={institution.collegePage}>{institution.college}</a><br />{institution.university}</p>
        </div>
        <nav aria-label="Footer navigation">
          {navigation.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
          <a href="/login">Log In</a>
        </nav>
        <small className="footer-copyright">© {new Date().getFullYear()} Stockroom · CICS</small>
      </div>
    </footer>
  )
}

export default function LandingPage() {
  const mainRef = useRef(null)

  useEffect(() => {
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return
    }

    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.remove('awaiting-reveal')
          observer.unobserve(entry.target)
        }
      }
    }, { threshold: 0.1 })

    const sections = mainRef.current.querySelectorAll('[data-reveal]')
    for (const section of sections) {
      if (section.getBoundingClientRect().top >= window.innerHeight) {
        section.classList.add('awaiting-reveal')
        observer.observe(section)
      }
    }

    return () => {
      observer.disconnect()
      for (const section of sections) section.classList.remove('awaiting-reveal')
    }
  }, [])

  return (
    <div id="top">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Header />
      <main id="main-content" ref={mainRef}>
        <Hero />
        <Features />
        <Categories />
        <Audiences />
        <Activity />
        <FAQ />
        <Support />
      </main>
      <Footer />
    </div>
  )
}
