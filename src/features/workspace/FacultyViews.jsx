import { useEffect, useState } from 'react'
import { Icon } from '../../components/Icons.jsx'
import { loanStatus, manilaDate } from '../../../shared/loan-status.js'
import { describeMovement } from '../../../shared/stock-history.js'
import { Action, ItemLabel, Search, Status, Table, TrackerCards, matches } from './WorkspaceUi.jsx'
import './faculty-workspace.css'

const localDate = new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeZone:'Asia/Manila'})
const localTime = new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Manila'})
const pesos = new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'})
const displayDate = value => value ? localDate.format(new Date(value)) : '—'
const time = value => value ? localTime.format(new Date(value)) : '—'

function useToday() {
  const [today,setToday] = useState(manilaDate)
  useEffect(() => {
    const update = () => setToday(manilaDate())
    const timer = window.setInterval(update,30000)
    window.addEventListener('focus',update)
    return () => { window.clearInterval(timer); window.removeEventListener('focus',update) }
  },[])
  return today
}

function LoanState({ request, today }) {
  const status = loanStatus(request,today)
  return <Status label={status === 'Borrowed' ? 'On loan' : status}>{status}</Status>
}

function Dates({ request, today }) {
  return <ItemLabel name={displayDate(request.due)} code={request.due === today && request.status === 'Borrowed' ? 'Due today' : 'Pickup ' + displayDate(request.start)}/>
}

const equipmentLabel = request => <ItemLabel name={request.itemName + ' × ' + request.quantity} code={request.code}/>
function ReturnAction({ request, open }) {
  return request.forceDeleted
    ? <a className="ws-action" href="/#support">Contact Stockroom</a>
    : <Action onClick={() => open('return',request)}>Return</Action>
}

const activeByDue = (a,b) => (a.due || '').localeCompare(b.due || '')
const requestMatch = (search,request) => matches(search,request.itemName,request.code,request.purpose,request.decision,request.notes)

export function FacultyDashboard({ data, open }) {
  const today = useToday()
  const requests = data.requests
  const active = requests.filter(request => request.status === 'Borrowed').sort(activeByDue)
  const recent = requests.filter(request => !request.forceDeleted)
  const metrics = [
    ['Pending requests',requests.filter(r => r.status === 'Pending').length,'clock','#loans','pending'],
    ['Active loans',active.length,'box','#active-loans',''],
    ['Overdue loans',active.filter(r => loanStatus(r,today) === 'Overdue').length,'alert','#active-loans','danger'],
    ['Returned loans',requests.filter(r => r.status === 'Returned').length,'check','#history','positive'],
  ]

  return <div className="faculty-content">
    <div className="faculty-trackers" aria-label="Borrowing overview">
      {metrics.map(([label,count,icon,href,tone]) => <a key={label} href={href} className="faculty-tracker" data-tone={tone}>
        <Icon name={icon} size={21}/><span>{label}</span><strong>{count.toLocaleString()}</strong>
      </a>)}
    </div>
    <section className="faculty-card" aria-labelledby="faculty-due">
      <header className="faculty-heading"><h2 id="faculty-due">Upcoming and overdue returns</h2>
        <a className="ws-btn" href="#active-loans">Active loans <Icon name="arrow" size={15}/></a>
      </header>
      <Table columns={['Equipment','Return date','Status','Action']} empty="You have no equipment to return."
        rows={active.slice(0,5).map(request => [request._id,equipmentLabel(request),<Dates request={request} today={today}/>,
          <LoanState request={request} today={today}/>,<ReturnAction request={request} open={open}/>])}/>
    </section>
    <section className="faculty-card" aria-labelledby="faculty-recent">
      <header className="faculty-heading"><h2 id="faculty-recent">Recent requests</h2>
        <a className="ws-btn primary" href="#inventory"><Icon name="plus" size={16}/>Request equipment</a>
      </header>
      <Table columns={['Equipment','Requested','Status']} empty="You haven’t requested equipment yet."
        rows={recent.slice(0,5).map(request => [request._id,equipmentLabel(request),time(request.createdAt),
          <LoanState request={request} today={today}/>])}/>
    </section>
  </div>
}

export function FacultyEquipment({ data, open }) {
  const [search,setSearch] = useState('')
  const [category,setCategory] = useState('')
  const directory = new Map(data.directory.map(entry => [entry._id,entry.name]))
  const items = data.items.filter(item => !item.archived && item.kind === 'equipment' && item.available > 0)
  const categories = [...new Set(items.map(item => item.category).filter(id => directory.has(id)))].sort((a,b) => directory.get(a).localeCompare(directory.get(b)))
  const visible = items.filter(item => (!category || item.category === category) &&
    matches(search,item.name,item.code,item.description,directory.get(item.category),directory.get(item.location)))

  return <div className="faculty-content">
    <div className="faculty-heading"><h2>Available equipment</h2><p role="status">{visible.length} of {items.length} items</p></div>
    <div className="faculty-tools">
      <Search search={search} onChange={setSearch} placeholder="Search equipment, ID or location"/>
      <select aria-label="Filter by category" value={category} onChange={e => setCategory(e.target.value)}>
        <option value="">All categories</option>{categories.map(id => <option key={id} value={id}>{directory.get(id)}</option>)}
      </select>
      {(search || category) && <button type="button" className="ws-btn" onClick={() => { setSearch(''); setCategory('') }}>Clear filters</button>}
    </div>
    <Table columns={['Equipment','Category','Location','Available quantity','Action']}
      empty={items.length ? 'No equipment matches these filters.' : 'No equipment is available to request right now.'}
      rows={visible.map(item => [item._id,<ItemLabel name={item.name} code={item.code} detail={item.description}/>,
        directory.get(item.category),directory.get(item.location),item.available + ' ' + item.unit,
        <Action onClick={() => open('borrow',item)}>Request</Action>])}/>
  </div>
}

const requestStages = [
  { status:'All',label:'All requests',icon:'clipboard' },
  { status:'Pending',label:'Pending',icon:'clock',tone:'pending' },
  { status:'Rejected',label:'Rejected',icon:'close',tone:'danger' },
  { status:'Cancelled',label:'Cancelled',icon:'archive',tone:'muted' },
]
const closedStatuses = ['Returned','Rejected','Cancelled']

export function FacultyRequests({ data, open }) {
  const [search,setSearch] = useState('')
  const [stage,setStage] = useState('All')
  const today = useToday()
  const requests = data.requests.filter(request => !request.forceDeleted)
  const totals = Object.fromEntries(requestStages.map(({status}) => [
    status,status === 'All' ? requests.length : requests.filter(r => r.status === status).length,
  ]))
  const visible = requests.filter(r => (stage === 'All' || r.status === stage) && requestMatch(search,r))
  return <div className="faculty-content">
    <TrackerCards stages={requestStages} totals={totals} selected={stage} onSelect={setStage}
      label="Request status" controls="faculty-request-results"/>
    <section id="faculty-request-results" aria-labelledby="faculty-request-heading">
      <header className="faculty-heading">
        <div><h2 id="faculty-request-heading">{requestStages.find(s => s.status === stage).label}</h2>
          <p>For return dates and equipment returns, open <a href="#active-loans">Active loans</a>.</p></div>
        <a className="ws-btn primary" href="#inventory"><Icon name="plus" size={16}/>Request equipment</a>
      </header>
      <div className="faculty-tools"><Search search={search} onChange={setSearch} placeholder="Search requests by equipment, ID or purpose"/></div>
      <Table columns={['Equipment','Proposed dates','Status','Purpose & decision','Actions']}
        empty="No requests match this view."
        rows={visible.map(r => [r._id,equipmentLabel(r),<ItemLabel name={displayDate(r.start)} code={'Return by ' + displayDate(r.due)}/>,
          <LoanState request={r} today={today}/>,<ItemLabel name={r.purpose} detail={r.decision || (r.status === 'Pending' && r.lastDelayAt ? 'Check your inbox for a delay update.' : '')}/>,
          r.status === 'Pending' ? <div className="ws-actions">
            <Action onClick={() => open('edit-request',r)}>Edit</Action>
            <Action danger onClick={() => open('cancel-request',r)}>Cancel</Action>
          </div> : '—'])}/>
    </section>
  </div>
}

export function FacultyActiveLoans({ data, open }) {
  const today = useToday()
  const [filter,setFilter] = useState('all')
  const [search,setSearch] = useState('')
  const active = data.requests.filter(r => r.status === 'Borrowed').sort(activeByDue)
  const visible = active.filter(r => (filter === 'all' || (filter === 'overdue' ? loanStatus(r,today) === 'Overdue' : r.due === today)) && requestMatch(search,r))
  return <div className="faculty-content">
    <div className="faculty-heading"><h2>Equipment to return</h2><p role="status">{visible.length} of {active.length} loans</p></div>
    <div className="faculty-tools">
      <Search search={search} onChange={setSearch} placeholder="Search active loans"/>
      <select aria-label="Filter active loans" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="all">All active loans</option><option value="today">Due today</option><option value="overdue">Overdue</option>
      </select>
    </div>
    <Table columns={['Equipment','Return date','Status','Purpose','Action']}
      empty={active.length ? 'No loans match these filters.' : 'You have no active loans.'}
      rows={visible.map(r => [r._id,equipmentLabel(r),<Dates request={r} today={today}/>,<LoanState request={r} today={today}/>,
        <ItemLabel name={r.purpose} detail={r.forceDeleted ? 'Stockroom will record the return.' : ''}/>,<ReturnAction request={r} open={open}/>])}/>
  </div>
}

function HistoryOutcome({ request }) {
  const r = request
  if (r.status === 'Cancelled') return r.cancelledAt ? 'Cancelled ' + time(r.cancelledAt) : 'Cancelled'
  if (r.status === 'Rejected') return r.decision || 'Request rejected'
  return <div className="ws-record">
    {r.returnedAt && <small>Returned {time(r.returnedAt)}</small>}
    <small>{r.damaged || 0} damaged · {r.missing || 0} missing</small>
    {r.notes && <small>{r.notes}</small>}
    {r.incident === 'Open' && <small>Awaiting incident review</small>}
    {r.incident === 'Reviewed' && <small>Fine {pesos.format((r.fineCents || 0) / 100)}{r.fineReason ? ' · ' + r.fineReason : ''}</small>}
  </div>
}

export function FacultyHistory({ data }) {
  const [view,setView] = useState('completed')
  const [search,setSearch] = useState('')
  const [status,setStatus] = useState('')
  const completed = data.requests.filter(r => closedStatuses.includes(r.status))
  const selectView = value => { setView(value); setSearch(''); setStatus('') }
  return <div className="faculty-content">
    <div className="faculty-tools">
      <button type="button" className="ws-btn loan-filter" aria-pressed={view === 'completed'} onClick={() => selectView('completed')}>Completed requests</button>
      <button type="button" className="ws-btn loan-filter" aria-pressed={view === 'activity'} onClick={() => selectView('activity')}>Loan activity</button>
      <Search search={search} onChange={setSearch} placeholder="Search borrowing history"/>
      {view === 'completed' && <select aria-label="Filter history by status" value={status} onChange={e => setStatus(e.target.value)}>
        <option value="">All outcomes</option>{closedStatuses.map(s => <option key={s}>{s}</option>)}
      </select>}
    </div>
    {view === 'completed' ? <Table columns={['Equipment','Requested','Status','Outcome']} empty="No completed requests match this view."
      rows={completed.filter(r => (!status || r.status === status) && requestMatch(search,r)).map(r => [
        r._id,equipmentLabel(r),time(r.createdAt),<Status>{r.status}</Status>,<HistoryOutcome request={r}/>])}/>
      : <Table columns={['Recorded','Equipment','Movement','Quantity','Notes']} empty="No loan activity matches this view."
        rows={data.transactions.map(describeMovement).filter(t => matches(search,t.itemName,t.code,t.movement,t.remarks)).map(t => [
          t._id,time(t.at),<ItemLabel name={t.itemName} code={t.code}/>,t.movement,t.quantity,t.remarks || '—'])}/>}
  </div>
}
