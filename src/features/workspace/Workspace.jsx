import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AdminDashboard } from './AdminViews.jsx'
import { ProfileSettings } from './ProfileSettings.jsx'
import { FacultyInbox, useFacultyInbox } from './FacultyInbox.jsx'
import { FacultyDashboard, FacultyEquipment, FacultyRequests, FacultyActiveLoans, FacultyHistory } from './FacultyViews.jsx'
import { Action, ItemLabel, Search, Status, Table, TrackerCards, matches } from './WorkspaceUi.jsx'
import { AdminDirectory } from './AdminDirectory.jsx'
import { WorkspaceNavigation } from './WorkspaceNavigation.jsx'
import { Icon } from '../../components/Icons.jsx'
import { confirmSignOut, savedNotice, inventorySuccess } from '../../lib/feedback.js'
import { StockChart } from './ReportChart.jsx'
import { downloadReport, summarizeReport } from './report-data.js'
import { inventoryStatuses, borrowingStatuses } from '../../../shared/report-options.js'
import './reports.css'
import { Editor, inventoryUnit } from './WorkspaceForms.jsx'
import { describeMovement, historyGroups } from '../../../shared/stock-history.js'
import { loanStatus, manilaDate, needsDeletionFollowUp } from '../../../shared/loan-status.js'
import './workspace.css'
import './admin-history.css'
import './loans.css'
import './accounts.css'
import './status-trackers.css'

const labels = { inbox:'Inbox', 'active-loans':'Active loans', dashboard: 'Dashboard', profile: 'Profile settings', inventory: 'Inventory', loans: 'Requests & loans', history: 'Stock history', directory: 'Directory', accounts: 'Accounts', reports: 'Reports' }
const icons = { inbox:'mail', 'active-loans':'clock', dashboard: 'dashboard', profile: 'profile', inventory: 'box', loans: 'clipboard', history: 'history', directory: 'layers', accounts: 'users', reports: 'chart' }
const roleNames = { faculty: 'Faculty', custodian: 'Custodian', admin: 'Admin' }
const overview = { title:'Overview', pages:['dashboard'] }
const settings = { title:'Settings', pages:['profile'] }
const inventoryOperations = { title:'Inventory operations', pages:['inventory','directory','history','loans'] }
const sections = {
  faculty: [
    overview,
    { title:'Borrowing', pages:['inventory','loans','active-loans','history'] },
    { title:'Notifications', pages:['inbox'] },
    settings,
  ],
  custodian: [overview,inventoryOperations,{ title:'Reporting', pages:['reports'] },settings],
  admin: [overview,inventoryOperations,{ title:'Administration', pages:['accounts','reports'] },settings],
}
const facultyLabels = { inventory:'Request equipment', loans:'My requests', history:'Borrowing history' }
const readable = v => String(v || '').toLowerCase().replaceAll('_',' ').replace(/^./, c => c.toUpperCase())
const time = v => v ? new Date(v).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' }) : '—'

async function request(path, body, signal) {
  const options = body ? { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) } : {}
  const response = await fetch('/api/inventory/' + path,{ ...options,signal })
  if (response.status === 401) { window.location.replace('/login'); throw new Error('Please sign in again.') }
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.message || 'Could not load inventory.'),{ code:data.code })
  return data
}

function Inventory({ data, open }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const showStock = data.user.role === 'custodian'
  const names = new Map(data.directory.map(r => [r._id,r.name]))
  const activeItems = data.items.filter(item => !item.archived)
  const statuses = [...new Set(activeItems.map(item => item.status))].sort()
  const visible = (status === 'Retired' ? data.items : activeItems).filter(item => {
    const category = names.get(item.category)
    const location = names.get(item.location)
    return (!status || item.status === status) && matches(search, item.name, item.code, item.description, category, location)
  })
  const empty = search ? 'No items match your search.' : status === 'Retired' ? 'No archived items.'
    : status ? 'No items have this status.'
    : 'No active inventory items.'

  return (
    <>
      <div className="ws-toolbar">
        <Search search={search} onChange={setSearch} placeholder="Search name, ID, category or location" />
        <select aria-label="Inventory status" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">Active inventory</option>
          {statuses.map(value => <option key={value}>{value}</option>)}
          <option value="Retired">Archived items</option>
        </select>
        <button className="ws-btn primary" onClick={() => open('item')}><Icon name="plus" size={16} />Add item</button>
      </div>
      <Table columns={['Name','ID','Category','Quantity (Available)','Unit','Status','Actions']} empty={empty}
        rows={visible.map(item => {
          const references = showStock ? [names.get(item.location),...(item.suppliers || []).map(key => names.get(key))].filter(Boolean) : []
          return [
            item._id,
            <ItemLabel name={item.name} code={references.join(' · ')} detail={showStock ? item.description : undefined}/>,
            <span className="ws-product-code">{item.code}</span>,
            names.get(item.category),
            showStock ? <ItemLabel name={item.available}
              code={(item.borrowed ?? 0) + ' on loan · ' + (item.damaged ?? 0) + ' damaged · ' + (item.missing ?? 0) + ' missing'}/>
              : item.available,
            readable(inventoryUnit(item.unit) || item.unit),
            <Status>{item.archived ? 'Archived' : item.status}</Status>,
            <InventoryActions item={item} showStock={showStock} open={open}/>,
          ]
        })}/>
    </>
  )
}

function InventoryActions({ item, showStock, open }) {
  if (item.archived) return item.retirementReason || '—'
  const hasOutstandingLoan = item.borrowed > 0
  return (
    <div className="ws-actions">
      <Action onClick={() => open('item', item)}>Edit</Action>
      {showStock && <Action onClick={() => open('movement', item)}>Stock</Action>}
      <Action danger onClick={() => open('retire', item)} disabled={hasOutstandingLoan}
        title={hasOutstandingLoan ? 'Return all loaned units before deleting this item' : undefined}>Delete</Action>
    </div>
  )
}

const loanStages = [
  { status: 'Pending', label: 'Pending', icon: 'clock', tone: 'pending' },
  { status: 'Borrowed', label: 'Approved (Borrowed)', icon: 'box' },
  { status: 'Overdue', label: 'Overdue', icon: 'alert', tone: 'danger' },
  { status: 'Rejected', label: 'Rejected', icon: 'close', tone: 'danger' },
  { status: 'Returned', label: 'Returned', icon: 'return', tone: 'positive' },
  { status: 'Cancelled', label: 'Cancelled', icon: 'archive', tone: 'muted' },
]
const loanLabels = Object.fromEntries(loanStages.map(({status,label}) => [status,label]))

function LoanActions({ request, open, item }) {
  const pending = request.status === 'Pending'
  const borrowed = request.status === 'Borrowed'
  const reviewRecord = { ...request, unit:request.unit || item?.unit, available:item?.available }
  return <div className="ws-actions">
    {(pending || borrowed) && !needsDeletionFollowUp(request) && <Action onClick={() => open('edit-request',reviewRecord)}>Edit</Action>}
    {borrowed && needsDeletionFollowUp(request) && <Action onClick={() => open('return',request)}>Record return</Action>}
    {pending && <Action onClick={() => open('review',reviewRecord)}>Review</Action>}
    {request.incident === 'Open' && <Action onClick={() => open('incident',request)}>Review incident</Action>}
    {!request.forceDeleted && <Action danger onClick={() => open('delete-request',request)}>Delete</Action>}
  </div>
}

function Loans({ data, open }) {
  const [filter, setFilter] = useState('')
  const [search, setSearch] = useState('')
  const [incidents, setIncidents] = useState(false)
  const [today, setToday] = useState(manilaDate)
  useEffect(() => {
    const tick = () => setToday(manilaDate())
    const timer = window.setInterval(tick, 30000)
    window.addEventListener('focus',tick)
    return () => { window.clearInterval(timer); window.removeEventListener('focus',tick) }
  },[])
  const totals = Object.fromEntries(loanStages.map(({status}) => [status,0]))
  const requests = data.requests.filter(request => !request.forceDeleted)
  const followUps = data.requests.filter(needsDeletionFollowUp)
  let openIncidents = 0
  for (const request of requests) {
    const status = loanStatus(request,today)
    if (Object.hasOwn(totals,status)) totals[status]++
    if (request.incident === 'Open') openIncidents++
  }
  const inventoryById = new Map(data.items.map(item => [item._id,item]))
  const showingFollowUps = filter === 'Deletion follow-up'
  const matchingStatus = showingFollowUps ? followUps : requests.filter(r => !filter || loanStatus(r,today) === filter)
  const visible = matchingStatus.filter(r => (!incidents || r.incident === 'Open')
    && matches(search,r.faculty,r.itemName,r.code,r.purpose))
  const hasFilters = Boolean(search.trim() || incidents)

  return <div className="loan-browser">
    <TrackerCards stages={loanStages.filter(stage => stage.status !== 'Cancelled' || totals.Cancelled)} totals={totals} selected={filter} label="Request status"
      controls="loan-results" onSelect={value => { setFilter(value); setIncidents(false) }} />
    <section id="loan-results" aria-labelledby="loan-view-heading">
      <div className="loan-list-header">
        <h2 id="loan-view-heading">{showingFollowUps ? filter : loanLabels[filter] || 'All requests'}</h2>
        <p role="status">{visible.length.toLocaleString()} of {matchingStatus.length.toLocaleString()} {matchingStatus.length === 1 ? 'request' : 'requests'}</p>
      </div>
      <div className="loan-tools">
        <Search search={search} onChange={setSearch} placeholder="Search item, ID, faculty or purpose" />
        <button className="ws-btn loan-filter" type="button" aria-pressed={!filter && !incidents} aria-controls="loan-results"
          onClick={() => { setFilter(''); setIncidents(false) }}>All requests</button>
        <button className="ws-btn loan-filter" type="button" aria-pressed={incidents} aria-controls="loan-results"
          onClick={() => { if (!incidents) setFilter(''); setIncidents(!incidents) }}>Open incidents ({openIncidents.toLocaleString()})</button>
        <button className="ws-btn loan-filter" type="button" aria-pressed={showingFollowUps} aria-controls="loan-results"
          onClick={() => { setFilter('Deletion follow-up'); setIncidents(false) }}>Deletion follow-up ({followUps.length.toLocaleString()})</button>
        {hasFilters && <button className="ws-btn" type="button" onClick={() => { setSearch(''); setIncidents(false) }}>Clear filters</button>}
      </div>
      {showingFollowUps && <p className="ws-hint">Record equipment returns and resolve incidents linked to deleted accounts or requests.</p>}
      {filter === 'Overdue' && data.overdueEmailEnabled === false &&
        <p className="ws-hint">Automatic overdue emails are awaiting EmailJS setup.</p>}
    <Table columns={['Request','Loan dates','Status','Review & return','Actions']} empty={matchingStatus.length ? 'No requests match these filters.' : 'No requests in this view yet.'}
      rows={visible.map(r=>[r._id,<ItemLabel name={r.itemName + ' × ' + r.quantity} code={r.code + ' · ' + r.faculty} detail={r.purpose}/>,
        <ItemLabel name={r.start} code={'Due ' + r.due}/>,<Status label={loanLabels[loanStatus(r,today)]}>{loanStatus(r,today)}</Status>,
        <div className="ws-record">{r.reviewedBy && <small>Reviewed by {r.reviewedBy}</small>}{r.decision && <small>{r.decision}</small>}
          {r.status === 'Pending' && r.lastDelayAt && <small>Delay notice sent {time(r.lastDelayAt)}</small>}
          {loanStatus(r,today) === 'Overdue' && r.overdueEmail?.due === r.due && r.overdueEmail.sentAt && <small>Overdue reminder sent {time(r.overdueEmail.sentAt)}</small>}
          {r.forceDeleted && <small>Request force deleted</small>}
          {r.borrowerDeletedAt && <small>Borrower account deleted</small>}
          {r.returnedAt && <small>Returned {time(r.returnedAt)} · {r.damaged} damaged · {r.missing} missing</small>}{r.notes && <small>{r.notes}</small>}
          {r.incident === 'Open' && <small>Incident awaiting review</small>}{r.incident === 'Reviewed' && <small>Fine decision · ₱{(r.fineCents/100).toFixed(2)} · {r.fineReason}</small>}</div>,
        <LoanActions request={r} item={inventoryById.get(r.itemId)} open={open} />])}/>
    </section>
  </div>
}

const accountStages = [
  { status:'All', label:'All accounts', icon:'users' },
  { status:'Pending approval', label:'Pending approval', icon:'clock', tone:'pending' },
  { status:'Active', label:'Active accounts', icon:'check', tone:'positive' },
  { status:'Inactive', label:'Inactive accounts', icon:'lock', tone:'muted' },
]

const accountStatus = account => account.pendingApproval ? 'Pending approval' : account.active ? 'Active' : 'Inactive'

function Accounts({ data, open }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('All')
  const [role, setRole] = useState('')
  const totals = { All:data.accounts.length, 'Pending approval':0, Active:0, Inactive:0 }
  const openRequests = new Map()
  const openIncidents = new Set()
  for (const account of data.accounts) totals[accountStatus(account)]++
  for (const request of data.requests) {
    if (request.status === 'Pending' || request.status === 'Borrowed') {
      openRequests.set(request.facultyId, (openRequests.get(request.facultyId) || 0) + 1)
    }
    if (request.status === 'Returned' && request.incident === 'Open') openIncidents.add(request.facultyId)
  }
  const selected = data.accounts.filter(account => status === 'All' || accountStatus(account) === status)
  const filtered = selected.filter(account => (!role || (account.role || 'unassigned') === role)
    && matches(search,account.username,account.email,account.role,account.fullName,account.employeeNo))
  const title = accountStages.find(stage => stage.status === status).label
  const hasFilters = Boolean(role || search.trim())
  return <div className="accounts-browser">
    <TrackerCards stages={accountStages} totals={totals} selected={status} onSelect={setStatus}
      label="Account status" controls="account-results"/>
    <section className="accounts-results" id="account-results" aria-labelledby="accounts-view-heading">
      <header className="accounts-heading">
        <div><h2 id="accounts-view-heading">{title}</h2>
          <p role="status">{filtered.length.toLocaleString()} of {selected.length.toLocaleString()} {selected.length === 1 ? 'account' : 'accounts'}</p>
        </div>
        <button type="button" className="ws-btn primary" onClick={() => open('account')}>
          <Icon name="plus" size={16}/>Create account
        </button>
      </header>
      <div className="accounts-filters">
        <Search search={search} onChange={setSearch} placeholder="Search username, name, email or college ID"/>
        <select aria-label="Filter by role" value={role} onChange={event => setRole(event.target.value)}>
          <option value="">All roles</option>
          <option value="admin">Admin</option><option value="custodian">Custodian</option>
          <option value="faculty">Faculty</option><option value="unassigned">Unassigned</option>
        </select>
        {hasFilters && <button type="button" className="ws-btn" onClick={() => { setSearch(''); setRole('') }}>Clear filters</button>}
      </div>
      {status === 'Pending approval' && selected.length > 0 && <p className="accounts-note">
        Verify the applicant and choose a role before activating their account.
      </p>}
      <Table columns={['Account','College ID','Role','Status','Open requests & loans','Actions']}
        empty={hasFilters ? 'No accounts match these filters.' : status === 'Pending approval' ? 'No registrations are awaiting approval.' : 'No accounts in this view.'}
        rows={filtered.map(account => {
          const current = account._id === data.user.id
          const count = openRequests.get(account._id) || 0
          const record = { ...account, current, openRequests:count, openIncident:openIncidents.has(account._id) }
          return [account._id,
            <ItemLabel name={account.username} code={account.email} detail={[account.fullName, current && 'Your account'].filter(Boolean).join(' · ')}/>,
            account.employeeNo || '—', roleNames[account.role] || 'Unassigned', <Status>{accountStatus(account)}</Status>,
            account.role === 'faculty' ? count.toLocaleString() : '—',
            <div className="ws-actions">
              <Action onClick={() => open('account',record)}>{account.pendingApproval ? 'Approve' : 'Edit'}</Action>
              {account.active && !account.pendingApproval && <Action onClick={() => open('recovery',account)}>Recovery</Action>}
              {!current && account.active && !account.pendingApproval &&
                <Action onClick={() => open('deactivate-account',record)}>Deactivate</Action>}
              {!current && <Action danger onClick={() => open('delete-account',record)}>Delete</Action>}
            </div>,
          ]
        })}/>
    </section>
  </div>
}

function AdminHistory({ data }) {
  const [group, setGroup] = useState('all')
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const transactions = data.transactions.map(describeMovement)
  const counts = new Map()
  for (const transaction of transactions) counts.set(transaction.group, (counts.get(transaction.group) || 0) + 1)

  const grouped = group === 'all' ? transactions : transactions.filter(transaction => transaction.group === group)
  const statuses = [...new Set(grouped.map(transaction => transaction.status))].sort()
  const visible = grouped.filter(t => (!status || t.status === status)
    && matches(search,t.itemName,t.code,t.actor,t.remarks,t.movement,t.status))
  const groupName = historyGroups.find(entry => entry.id === group).label

  return (
    <div className="admin-history">
      <div className="history-groups" role="group" aria-label="Transaction category">
        {historyGroups.filter(entry => entry.id !== 'other' || counts.has('other') || group === 'other').map(entry => (
          <button className="history-group" type="button" key={entry.id} aria-pressed={group === entry.id}
            aria-controls="history-results" onClick={() => { setGroup(entry.id); setStatus('') }}>
            <Icon name={entry.icon} size={20} />
            <span>{entry.label}</span>
            <strong>{(entry.id === 'all' ? transactions.length : counts.get(entry.id) || 0).toLocaleString()}</strong>
          </button>
        ))}
      </div>
      <section id="history-results" aria-labelledby="history-heading">
        <div className="history-header">
          <h2 id="history-heading">{groupName}</h2>
          <p role="status">{visible.length.toLocaleString()} of {grouped.length.toLocaleString()} transactions</p>
        </div>
        <div className="history-filters">
          <Search search={search} onChange={setSearch} placeholder="Search item, ID, staff or remarks" />
          <select aria-label="Transaction status" value={status} onChange={event => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            {statuses.map(value => <option key={value}>{value}</option>)}
          </select>
          {(search || status) && <button type="button" className="ws-btn" onClick={() => { setSearch(''); setStatus('') }}>Clear filters</button>}
        </div>
        <Table columns={['Recorded','Item','Transaction','Status','Quantity','Recorded by','Remarks']}
          rows={visible.map(t => [t._id,time(t.at),<ItemLabel name={t.itemName} code={t.code} />,
            <ItemLabel name={t.movement} code={group === 'all' ? historyGroups.find(entry => entry.id === t.group).label : ''} />,
            <span className="ws-status history-status" data-tone={t.tone}>{t.status}</span>,
            <div className="ws-record"><strong>{t.quantity ?? '—'}</strong>{t.changes.map(([label,value]) =>
              <small key={label}>{label} {value > 0 ? '+' : ''}{value}</small>)}</div>,t.actor,t.remarks || '—'])}
          empty={grouped.length ? 'No transactions match these filters.' : 'No transactions in this category yet.'} />
      </section>
    </div>
  )
}

const compactReport = window.matchMedia('(max-width: 720px), (max-width: 950px) and (max-height: 480px)')
function subscribeReportSize(onChange) {
  compactReport.addEventListener('change', onChange)
  return () => compactReport.removeEventListener('change', onChange)
}
function ReportResults({ report, empty }) {
  const compact = useSyncExternalStore(subscribeReportSize, () => compactReport.matches)
  const { columns } = report
  const rows = report.rows.map(row => row.map((value, i) =>
    value && ['Requested','Returned','Recorded'].includes(columns[i]) ? time(value) : value))
  if (!compact || !rows.length) {
    return <Table report columns={columns} rows={rows.map((row,i) => [i,...row])} empty={empty}/>
  }
  const item = columns.indexOf('Item')
  const code = columns.indexOf('Code')
  const status = columns.indexOf('Status')
  return <div className="report-list">{rows.map((row,i) =>
    <details className="report-entry" key={i}><summary>
      <span><strong>{row[item]}</strong><small>{row[code]} · {row[status]}</small></span>
      <Icon name="plus" size={16}/>
    </summary><dl>{columns.map((label,j) => [item,code,status].includes(j) ? null :
      <div key={label}><dt>{label}</dt><dd>{row[j] === '' || row[j] == null ? '—' : row[j]}</dd></div>)}</dl></details>
  )}</div>
}

const reportTypes = [
  { id:'inventory', label:'Inventory balances', detail:'Stock quantities by category, location, and condition.', icon:'box' },
  { id:'borrowing', label:'Borrowing activity', detail:'Requests, active loans, returns, and fines.', icon:'clipboard' },
  { id:'movements', label:'Stock movements', detail:'Receipts, checkouts, adjustments, damage, and loss.', icon:'history' },
]

function ReportFilters({ type, directory }) {
  const [scope, setScope] = useState('active')
  const refs = kind => directory.filter(record => record.kind === kind).map(record => (
    <option key={record._id} value={record._id}>{record.name}</option>
  ))
  if (type === 'inventory') return <>
    <label className="ws-field"><span>Inventory scope</span><select name="scope" value={scope} onChange={e => setScope(e.target.value)}>
      <option value="active">Active inventory</option><option value="archived">Archived items</option><option value="all">Active and archived</option>
    </select></label>
    <label className="ws-field"><span>Category</span><select name="category">
      <option value="">All categories</option>{refs('category')}
    </select></label>
    <label className="ws-field"><span>Storage location</span><select name="location">
      <option value="">All locations</option><option value="unassigned">Unassigned</option>{refs('location')}
    </select></label>
    {scope !== 'archived' && <label className="ws-field"><span>Inventory status</span><select name="status" key={scope}>
      <option value="">All statuses</option>{inventoryStatuses.filter(s => scope === 'all' || s !== 'Retired').map(s =>
        <option key={s} value={s}>{s === 'Retired' ? 'Archived' : s}</option>)}
    </select></label>}
  </>
  return <>
    <label className="ws-field"><span>{type === 'borrowing' ? 'Requested from' : 'Recorded from'}</span><input type="date" name="from"/></label>
    <label className="ws-field"><span>Through</span><input type="date" name="to"/></label>
    {type === 'borrowing' ? <label className="ws-field"><span>Request status</span><select name="status">
      <option value="">All statuses</option>{borrowingStatuses.map(s => <option key={s} value={s}>{s === 'Borrowed' ? 'Approved (Borrowed)' : s}</option>)}
    </select></label> : <label className="ws-field"><span>Transaction category</span><select name="group">
      <option value="">All categories</option>{historyGroups.filter(group => group.id !== 'all').map(group =>
        <option key={group.id} value={group.id}>{group.label}</option>)}
    </select></label>}
  </>
}

function Reports({ data }) {
  const [type, setType] = useState('inventory')
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function generate(event) {
    event.preventDefault()
    if (busy) return
    const params = new URLSearchParams(new FormData(event.currentTarget))
    params.set('type',type)
    setBusy(true); setError(''); setReport(null)
    try { setReport({ ...await request('reports?' + params), type }) }
    catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }

  return <div className="reports-workspace">
    <div className="report-types" role="group" aria-label="Report type">
      {reportTypes.map(option => <button className="report-type" type="button" key={option.id}
        aria-pressed={type === option.id} aria-controls="report-builder" disabled={busy}
        onClick={() => { if (type === option.id) return; setType(option.id); setReport(null); setError('') }}>
        <span className="report-type-icon"><Icon name={option.icon} size={21}/></span>
        <span><strong>{option.label}</strong><small>{option.detail}</small></span>
      </button>)}
    </div>
    <form className="report-builder reports-card" id="report-builder" onSubmit={generate} onChange={() => { setReport(null); setError('') }}>
      <h2><Icon name="file" size={20}/>Report filters</h2>
      <fieldset disabled={busy} className="reports-fields"><ReportFilters key={type} type={type} directory={data.directory}/></fieldset>
      {type !== 'inventory' && <p className="report-help">Dates are inclusive and use Philippine time.</p>}
      <button className="ws-btn primary" type="submit" disabled={busy}><Icon name="chart" size={17}/>{busy ? 'Generating…' : 'Generate report'}</button>
      {error && <p role="alert" className="ws-error">{error}</p>}
    </form>
    {report && <GeneratedReport report={report} />}
  </div>
}

const reportPageSize = 25

function GeneratedReport({ report }) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const rows = report.rows.filter(row => matches(search,...row))
  const preview = { ...report, rows }
  const summary = summarizeReport(preview)
  const offset = page * reportPageSize
  const shown = rows.slice(offset,offset + reportPageSize)
  return <section className="generated-report" aria-labelledby="report-results-title">
    <header className="report-preview-header">
      <div><h2 id="report-results-title">{reportTypes.find(option => option.id === report.type).label}</h2>
        <p>Generated {time(report.generatedAt)}</p></div>
      <button type="button" className="ws-btn primary" disabled={!rows.length} onClick={() => downloadReport(preview)}>
        <Icon name="download" size={16}/>Download CSV
      </button>
    </header>
    <div className="report-preview-tools">
      <Search search={search} onChange={value => { setSearch(value); setPage(0) }} placeholder="Search report results"/>
      <p role="status">{rows.length.toLocaleString()} of {report.rows.length.toLocaleString()} records{search.trim() ? ' match your search' : ''}</p>
    </div>
    <div className="report-summary">
      <dl className="report-metrics">{summary.metrics.map(([label,value]) => (
        <div key={label}><dt>{label}</dt><dd>{value.toLocaleString()}</dd></div>
      ))}</dl>
      <StockChart title={summary.title} groups={summary.groups} unit={summary.unit} scope="Matching records"/>
    </div>
    <ReportResults key={page + ':' + search} report={{ ...report, rows:shown }}
      empty={search.trim() ? 'No results match your search.' : 'No records match these report filters.'}/>
    {rows.length > reportPageSize && <nav className="report-pagination" aria-label="Report pages">
      <button type="button" className="ws-btn" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Rows {(offset+1).toLocaleString()}–{(offset+shown.length).toLocaleString()} of {rows.length.toLocaleString()}</span>
      <button type="button" className="ws-btn" disabled={offset+shown.length >= rows.length} onClick={() => setPage(page + 1)}>Next</button>
    </nav>}
  </section>
}

const facultyViews = { dashboard:FacultyDashboard, inventory:FacultyEquipment, loans:FacultyRequests, 'active-loans':FacultyActiveLoans, history:FacultyHistory }

const views = { inventory:Inventory, loans:Loans, directory:AdminDirectory, accounts:Accounts, history:AdminHistory, reports:Reports }

export default function Workspace() {
  const [data,setData] = useState(null)
  const signingOut = useRef(false)
  const [page,setPage] = useState(location.hash.slice(1))
  const [editor,setEditor] = useState(null)
  const [error,setError] = useState('')
  const [loading,setLoading] = useState(true)
  const workspaceRequest = useRef(null)
  const refresh = useCallback(async ({ quiet = false } = {}) => {
    if (quiet && workspaceRequest.current) return
    workspaceRequest.current?.abort()
    const controller = new AbortController()
    workspaceRequest.current = controller
    if (!quiet) {
      setError('')
      setLoading(true)
    }
    try {
      const latest = await request('workspace',undefined,controller.signal)
      if (!controller.signal.aborted) {
        setData(latest)
        setError('')
      }
    } catch (failure) {
      if (!controller.signal.aborted && !quiet) setError(failure.message)
    } finally {
      if (workspaceRequest.current === controller) {
        workspaceRequest.current = null
        setLoading(false)
      }
    }
  },[])
  useEffect(() => {
    void refresh()
    return () => {
      workspaceRequest.current?.abort()
      workspaceRequest.current = null
    }
  },[refresh])
  useEffect(() => {
    const sync = () => { if (!document.hidden) void refresh({ quiet:true }) }
    const change = () => {
      setPage(location.hash.slice(1))
      setEditor(null)
      void refresh({ quiet:true })
    }
    window.addEventListener('hashchange',change)
    window.addEventListener('focus',sync)
    document.addEventListener('visibilitychange',sync)
    return () => {
      window.removeEventListener('hashchange',change)
      window.removeEventListener('focus',sync)
      document.removeEventListener('visibilitychange',sync)
    }
  },[refresh])
  const role = data?.user.role
  const inbox = useFacultyInbox(role === 'faculty',request)
  const pageLabel = key => (role === 'faculty' && facultyLabels[key]) || labels[key]
  const groups = (sections[role] || []).map(({ title, pages }) => ({
    title, links: pages.map(key => ({ key, label: pageLabel(key), icon: icons[key], ...(key === 'inbox' && { badge:inbox.unread }) })),
  }))
  const allowed = groups.flatMap(group => group.links.map(link => link.key))
  const current = allowed.includes(page) ? page : allowed[0]
  const title = pageLabel(current) || 'Workspace'
  useEffect(()=>{ document.title = title + ' | Stockroom' },[title])
  async function save(path,body) {
    await request(path,body)
    const messages = { account: 'Account saved', 'deactivate-account':'Account deactivated', 'delete-account':'Account deleted', directory: 'Directory updated', item: 'Inventory item saved', movement: 'Stock movement recorded', retire: 'Item moved to archive', borrow: 'Request submitted', review: body.action === 'delay' ? 'Faculty update sent' : 'Decision saved and faculty notified', return: 'Return recorded', incident: 'Incident reviewed', 'edit-request': 'Request updated', 'cancel-request': 'Request cancelled', 'delete-request': 'Request deleted' }
    setEditor(null)
    if (['item','retire'].includes(editor.mode)) {
      const action = editor.mode === 'retire' ? 'deleted' : body.id ? 'updated' : 'added'
      void inventorySuccess(action, body.name || editor.record.name)
    } else if (editor.mode === 'account' && body.approving) savedNotice('Registration approved')
    else if (body.force) savedNotice(editor.mode === 'delete-request' ? 'Request force deleted' : 'Account force deleted')
    else savedNotice(messages[editor.mode])
    await refresh()
  }
  async function saveProfile(fields) {
    const { account } = await request('profile', fields)
    setData(previous => ({
      ...previous,
      user: { ...previous.user, email: account.email },
      ...(previous.user.role !== 'admin' && { profile:account }),
      accounts: previous.accounts.map(entry => entry._id === account._id ? account : entry),
    }))
    savedNotice('Profile saved')
    return account
  }

  async function changePassword(fields) {
    const response = await fetch('/api/auth/change-password', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields),
    })
    if (response.status === 401) window.location.replace('/login')
    const result = await response.json()
    if (!response.ok) throw new Error(result.message || 'Could not change your password.')
  }

  async function signOut(drawer) {
    if (signingOut.current) return
    signingOut.current = true
    try {
      const confirmed = await confirmSignOut(async () => {
        const response = await fetch('/api/auth/logout', {
          method:'POST', headers:{'Content-Type':'application/json'}, body:'{}',
        })
        if (!response.ok) throw new Error('Sign-out failed.')
      }, drawer)
      if (confirmed) window.location.replace('/login')
    } catch {
      setError('Could not open the sign-out confirmation. Try again.')
    } finally {
      signingOut.current = false
    }
  }
  const View = role === 'faculty' ? facultyViews[current] : views[current]
  const account = data?.profile || data?.accounts.find(entry => entry._id === data.user.id) || data?.user
  const open = (mode,record={}) => setEditor({mode,record})
  const showInventoryMetrics = role !== 'faculty' && (current === 'dashboard' || current === 'inventory')
  const stock = data?.items.filter(item => !item.archived) || []
  const inventoryMetrics = [
    ['Available','available','box'], ['Borrowed','borrowed','return'],
    ['Damaged','damaged','alert'], ['Missing','missing','search'],
  ].map(([label,key,icon]) => [label, stock.reduce((sum,item) => sum + (item[key] || 0), 0), icon])
  return <div className="ws">
    <a className="skip-link" href="#workspace-main" onClick={e => { e.preventDefault(); document.getElementById('workspace-main').focus() }}>Skip to workspace</a>
    <div className="ws-shell">
    <WorkspaceNavigation account={account} roleLabel={roleNames[role]} groups={groups} current={current} signOut={signOut} />
    <main id="workspace-main" className="ws-main" tabIndex={-1}>
      <header className="ws-title"><div><p>{roleNames[role] || 'Department'} workspace <span aria-hidden="true">/</span> CICS</p>
        <h1>{title}</h1></div>
        {current !== 'profile' && <button className="ws-btn refresh-button" disabled={loading} onClick={() => refresh()}><Icon name="reset" size={16}/>{loading ? 'Loading…':'Refresh'}</button>}
      </header>
      {error && <p className="ws-error" role="alert"><Icon name="alert" size={18}/>{error}</p>}
      {loading && !data && <div className="ws-loading" role="status"><span className="sr-only">Loading your workspace</span>
        <div aria-hidden="true"/><div aria-hidden="true"/><div aria-hidden="true"/><div aria-hidden="true"/>
      </div>}
      {data && <>{showInventoryMetrics && <div className="ws-stats" data-dashboard="true">{inventoryMetrics.map(([label,n,icon]) =>
        <div key={label}><span className="metric-icon"><Icon name={icon} size={21}/></span><span>{label} units</span><strong>{n.toLocaleString()}</strong></div>)}</div>}
        <section key={current} className="ws-panel" aria-label={title}>
          {role !== 'faculty' && current === 'dashboard' && <AdminDashboard items={stock} balances={inventoryMetrics.map(([label,count]) => [label,count])} />}
          {current === 'inbox' && role === 'faculty' && <FacultyInbox inbox={inbox} />}
          {current === 'profile' && <ProfileSettings account={account} roleLabel={roleNames[role]} saveProfile={saveProfile} changePassword={changePassword} signOut={signOut} />}
          {View && <View data={data} open={open} />}
        </section></>}
    </main></div>{editor && <Editor {...editor} role={role} directory={data.directory} save={save} close={()=>setEditor(null)}/>}</div>
}
