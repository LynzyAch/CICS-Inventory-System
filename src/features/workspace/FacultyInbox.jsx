import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '../../components/Icons.jsx'
import { confirmChange, savedNotice } from '../../lib/feedback.js'
import { displayLoanSchedule } from '../../../shared/loan-status.js'
import './faculty-inbox.css'

export function useFacultyInbox(enabled, request) {
  const [messages,setMessages] = useState([])
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState('')
  const inFlight = useRef(false)
  const deletedIds = useRef(new Set())
  const refresh = useCallback(async () => {
    if (!enabled || inFlight.current) return
    inFlight.current = true
    try {
      const result = await request('inbox')
      setMessages(previous => {
        const read = new Map(previous.map(message => [message._id,message.readAt]))
        return result.messages.filter(message => !deletedIds.current.has(message._id))
          .map(message => ({ ...message, readAt:message.readAt || read.get(message._id) }))
      })
      setError('')
    } catch (failure) {
      setError(failure.message || 'Could not load your inbox.')
    } finally {
      inFlight.current = false
      setLoading(false)
    }
  },[enabled,request])

  useEffect(() => {
    if (!enabled) return
    void refresh()
    const refreshVisible = () => { if (!document.hidden) void refresh() }
    const timer = window.setInterval(refreshVisible,20000)
    window.addEventListener('focus',refreshVisible)
    document.addEventListener('visibilitychange',refreshVisible)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus',refreshVisible)
      document.removeEventListener('visibilitychange',refreshVisible)
    }
  },[enabled,refresh])

  async function markRead(id) {
    const { readAt } = await request('inbox/' + id + '/read',{})
    setMessages(previous => previous.map(message => message._id === id ? { ...message, readAt } : message))
  }

  async function deleteMessage(id) {
    await request('inbox/' + id + '/delete',{})
    deletedIds.current.add(id)
    setMessages(previous => previous.filter(message => message._id !== id))
  }

  return { messages, loading, error, refresh, markRead, deleteMessage,
    unread:messages.filter(message => !message.readAt).length }
}

const formatTime = new Intl.DateTimeFormat('en-PH',{ dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Manila' })
const titles = { Approved:'Request approved', Rejected:'Request rejected', Delayed:'Delay notice', Updated:'Request terms updated', Removed:'Request removed', Overdue:'Equipment return overdue' }
const defaultMessages = {
  Approved:'Your request was approved for the terms shown below.',
  Rejected:'Your request was declined.',
  Delayed:'The review is delayed and your request is still pending.',
  Updated:'Staff updated the terms shown below.',
  Overdue:'The return deadline has passed. If you still have the equipment, please return it to Stockroom as soon as possible.',
}

function Terms({ label, terms }) {
  return <div className="inbox-terms">
    <h4>{label}</h4>
    <dl>
      <div><dt>Quantity</dt><dd>{terms.quantity ?? '—'}</dd></div>
      {terms.start && <div><dt>Pickup</dt><dd>{displayLoanSchedule(terms.start,terms.startTime)}</dd></div>}
      <div><dt>Return by</dt><dd>{displayLoanSchedule(terms.due,terms.dueTime)}</dd></div>
      {terms.purpose && <div><dt>Purpose</dt><dd>{terms.purpose}</dd></div>}
    </dl>
  </div>
}

function InboxMessage({ message, markRead, deleteMessage }) {
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  async function read() {
    if (busy) return
    setBusy(true)
    setError('')
    try { await markRead(message._id) }
    catch (failure) { setError(failure.message || 'Could not mark this message as read.') }
    finally { setBusy(false) }
  }
  async function remove() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (!await confirmChange({ title:'Delete this message?', text:'This message will be removed from your inbox.', button:'Delete message' })) return
      await deleteMessage(message._id)
      savedNotice('Message deleted')
    } catch (failure) {
      setError(failure.message || 'Could not delete this message.')
    } finally {
      setBusy(false)
    }
  }
  const changed = message.terms && ['quantity','start','startTime','due','dueTime','purpose'].some(key => message.terms[key] !== message.requested?.[key])
  return <article className="inbox-message" data-unread={!message.readAt} data-type={message.type}>
    <div className="inbox-message-heading">
      <div>
        <h3>{titles[message.type] || 'Request update'}</h3>
        <p>{message.itemName}{message.code && ' · ' + message.code}</p>
      </div>
      {!message.readAt && <span className="inbox-new">Unread</span>}
    </div>
    <p className="inbox-meta">{message.type === 'Overdue' ? 'Stockroom' : message.reviewerRole === 'custodian' ? 'Custodian' : 'Admin'} · <time dateTime={message.createdAt}>{formatTime.format(new Date(message.createdAt))}</time></p>
    <p className="inbox-note">{message.message || defaultMessages[message.type] || 'A staff member updated your request.'}</p>
    <div className="inbox-terms-grid">
      {message.requested && <Terms label="Faculty request" terms={message.requested}/>}
      {(message.type === 'Approved' || message.type === 'Overdue' || changed) && message.terms && <Terms
        label={message.type === 'Overdue' ? 'Overdue loan' : message.type === 'Approved' ? 'Approved terms' : 'Updated terms'} terms={message.terms}/>}
    </div>
    {error && <p role="alert" className="ws-error">{error}</p>}
    <div className="ws-actions">
      {!message.readAt && <button type="button" className="ws-btn" onClick={read} disabled={busy}><Icon name="check" size={16}/>Mark as read</button>}
      <button type="button" className="ws-action" data-danger="true" onClick={remove} disabled={busy}>
        <Icon name="archive" size={16}/>Delete message
      </button>
    </div>
  </article>
}

export function FacultyInbox({ inbox }) {
  const [onlyUnread,setOnlyUnread] = useState(false)
  const { messages, loading, error, refresh, markRead, deleteMessage, unread } = inbox
  const visible = onlyUnread ? messages.filter(message => !message.readAt) : messages
  return <div className="faculty-content">
    <header className="faculty-heading">
      <div><h2>Request updates</h2><p aria-live="polite">{unread} unread</p></div>
      <div className="ws-actions" role="group" aria-label="Filter messages">
        <button type="button" className="ws-btn loan-filter" aria-pressed={!onlyUnread} onClick={() => setOnlyUnread(false)}>All messages</button>
        <button type="button" className="ws-btn loan-filter" aria-pressed={onlyUnread} onClick={() => setOnlyUnread(true)}>Unread</button>
      </div>
    </header>
    {error && <div className="ws-actions"><p role="alert" className="ws-error">{error}</p><button type="button" className="ws-btn" onClick={refresh}>Retry</button></div>}
    {loading ? <p role="status">Loading inbox…</p> : visible.length ? <div className="inbox-messages">
      {visible.map(message => <InboxMessage key={message._id} message={message} markRead={markRead} deleteMessage={deleteMessage}/>)}
    </div> : !error && <div className="ws-empty"><Icon name="mail" size={27}/><p>{onlyUnread ? 'No unread messages.' : 'Updates about your equipment requests will appear here.'}</p></div>}
  </div>
}
