import { useEffect, useRef, useState } from 'react'

import { Icon } from '../../components/Icons.jsx'
import { confirmChange } from '../../lib/feedback.js'
import { reviewedBy } from './WorkspaceUi.jsx'
import { displayLoanSchedule, manilaDate, requestDeletionBlock } from '../../../shared/loan-status.js'

function decision(mode, record, body) {
  if (mode === 'retire') return { title: 'Delete this item?', text: record.name + ' will move to archived inventory, and pending requests for it will close.', button: 'Delete item' }
  if (mode === 'review' && body.action === 'reject') return { title: 'Reject this request?', text: record.faculty + ' will see your reason for declining the loan.', button: 'Reject request' }
  if (mode === 'account' && record.active && !body.active) return { title: 'Deactivate this account?', text: record.email + ' will lose access to Stockroom.', button: 'Deactivate account' }
  if (mode === 'incident' && body.fineCents > 0) return { title: 'Record this fine?', text: 'Record ₱' + (body.fineCents / 100).toFixed(2) + ' against the loan for ' + record.itemName + '.', button: 'Record fine' }
}

function Field({ label, name, value, type = 'text', options, optional = false, ...props }) {
  const base = { name, 'aria-label': label, defaultValue: value, required: !optional, ...props }
  return <label className="ws-field"><span>{label}</span>
    {options ? <select {...base}>{options.map(o => {
      const [key, text] = Array.isArray(o) ? o : [o, o]
      return <option key={key} value={key}>{text}</option>
    })}</select> : type === 'textarea' ? <textarea {...base} rows={3}/> : <input type={type} {...base}/>}
  </label>
}

export function editorTitle(mode, record) {
  return ({ recovery: 'Password recovery', 'deactivate-account':'Deactivate account?', 'delete-account':'Delete account?', account: record.pendingApproval ? 'Approve registration' : record._id ? 'Edit account' : 'Create account', directory: (record._id ? 'Edit ' : 'Add ') + record.kind,
    item: record._id ? 'Edit inventory item' : 'Add inventory item', movement: 'Record stock movement', retire: 'Delete item',
    borrow: 'Request equipment', 'edit-request': 'Edit request', 'cancel-request': 'Cancel this request?', 'delete-request': 'Delete request?', review: record.status === 'Borrowed' ? 'Review approved loan' : 'Review borrowing request', return: 'Record equipment return', incident: 'Review damage or loss' })[mode]
}

function AccountFields({ r }) {
  return <>
    <Field name="username" label="Username" value={r.username} minLength={3} maxLength={40}/>
    <Field name="fullName" label="Full name" value={r.fullName || r.username}/>
    <Field name="email" type="email" label="Email" value={r.email}/>
    <Field name="employeeNo" label="College ID (optional)" value={r.employeeNo} optional/>
    {r.current ? <p className="ws-hint">Your account has the Admin role and stays active.</p> : <>
    <Field name="role" label="Role" value={r.role || (r.pendingApproval ? '' : 'faculty')} options={[...(r.pendingApproval ? [['','Choose a role']] : []),['faculty','Faculty'],['custodian','Custodian'],['admin','Admin']]}/>
    {r.pendingApproval ? <p className="ws-hint">Approving activates this account with the selected role.</p> : <Field name="active" label="Account status" value={r.active === false ? 'false' : 'true'} options={[['true','Active'],['false','Inactive']]}/>}
      {r.openRequests > 0 && <p className="ws-hint">Resolve this faculty member’s open requests and loans before deactivating the account or changing its role.</p>}
    </>}
    <Field name="password" type="password" label={r._id ? 'New password (leave blank to keep current password)' : 'Password (at least 6 characters)'} optional={!!r._id} minLength={6} maxLength={256} autoComplete="new-password"/>
  </>
}
function DirectoryFields({ r }) {
  return <>
    <Field name="name" label="Name" value={r.name}/>
    {r.kind === 'category' && <Field name="description" label="Description (optional)" value={r.description} optional/>}
    {r.kind === 'location' && <Field name="roomCode" label="Room code (optional)" value={r.roomCode} optional/>}
    {r.kind === 'supplier' && [['contactPerson','Contact person'],['phone','Phone'],['email','Email'],['address','Address']].map(([name,label]) =>
      <Field key={name} name={name} label={label + ' (optional)'} type={name === 'email' ? 'email' : 'text'} value={r[name]} optional/>)}
  </>
}
export function inventoryUnit(unit) {
  const name = (unit || '').toLowerCase()
  if (['set', 'sets', 'kit', 'kits', 'pack', 'packs'].includes(name)) return 'set'
  if (['unit', 'units', 'piece', 'pieces'].includes(name)) return 'piece'
  return ''
}

function InventoryFields({ r, directory, showDetails }) {
  const categories = directory.filter(entry => entry.kind === 'category')
  const populated = ['available', 'damaged', 'missing'].filter(key => r[key] > 0)
  const initial = populated.length > 1 ? 'preserve' : populated[0] || 'available'
  const total = (r.available || 0) + (r.damaged || 0) + (r.missing || 0)
  const [condition, setCondition] = useState(initial)
  const [quantity, setQuantity] = useState(r._id ? initial === 'preserve' ? r.available : total : 1)
  function changeCondition(event) {
    const value = event.target.value
    if (initial === 'preserve') setQuantity(value === 'preserve' ? r.available : total)
    setCondition(value)
  }
  const options = [['available','Available'], ['damaged','Damaged'], ['missing','Missing']]
  if (initial === 'preserve') options.unshift(['preserve','Keep current conditions'])
  const currentUnit = r._id ? inventoryUnit(r.unit) : 'piece'
  return <>
    <Field name="name" label={r._id ? 'Item name' : 'Name'} value={r.name} maxLength={160}/>
    <Field name="code" label="ID" value={r.code} maxLength={60}/>
    <Field name="category" label="Category" value={r.category || ''} options={[['','Choose a category'], ...categories.map(c => [c._id,c.name])]}/>
    {!categories.length && <p className="ws-hint">Add a category in Directory first.</p>}
    <label className="ws-field"><span>Quantity</span><input type="number" name="quantity" min="0" max="1000000" step="1" required value={quantity} onChange={e => setQuantity(e.target.value)}/></label>
    {showDetails ? <Field name="unit" label="Unit" value={r.unit || 'piece'} maxLength={32}/> :
      <Field name="unit" label="Unit" value={currentUnit} options={[...(!currentUnit ? [['','Choose a unit (previously ' + r.unit + ')']] : []), ['set','Set'], ['piece','Piece']]}/>}
    <Field name="condition" label="Status" value={initial} options={options} onChange={changeCondition}/>
    <p className="ws-hint">{condition === 'preserve'
      ? 'Quantity updates available units. Damaged and missing counts are kept.'
      : 'Quantity is the number of non-loaned units in the selected condition.'}
      {r._id && condition !== initial && condition !== 'preserve' && ' Saving moves all non-loaned units into this condition.'}
      {r.borrowed > 0 && ' ' + r.borrowed + ' on loan are tracked separately.'}</p>
    <Field name="description" label="Description (optional)" type="textarea" value={r.description} optional maxLength={600}/>
    {showDetails && <InventoryDetails r={r} directory={directory}/>}
  </>
}

function InventoryDetails({ r, directory }) {
  const refs = kind => directory.filter(entry => entry.kind === kind).map(entry => [entry._id,entry.name])
  const suppliers = refs('supplier')
  return <details className="inventory-details">
    <summary>Item type, location and stock settings</summary>
    {!r._id && <Field name="kind" label="Item type" value="equipment"
      options={[['equipment','Borrowable equipment'],['supply','Consumable supply']]}/>}
    <Field name="location" label="Primary storage location" value={r.location || ''} optional
      options={[[ '', 'Unassigned' ], ...refs('location')]}/>
    <Field name="reorder" label="Low-stock threshold" type="number" min="0" max="1000000" value={r.reorder ?? 0}/>
    {suppliers.length > 0 && <fieldset className="ws-choices"><legend>Suppliers (optional)</legend>{suppliers.map(([key,name]) =>
      <label key={key}><input type="checkbox" name="suppliers" value={key} defaultChecked={r.suppliers?.includes(key)}/> {name}</label>)}</fieldset>}
  </details>
}

function RequestedTerms({ record }) {
  const request = record.requested || record
  const facts = [
    ['Item',record.itemName],['Item ID',record.code],['Faculty',record.faculty],
    ['Requested quantity',String(request.quantity) + (record.unit ? ' ' + record.unit : '')],
    ['Requested pickup',displayLoanSchedule(request.start,request.startTime)],['Requested return',displayLoanSchedule(request.due,request.dueTime)],
    ...(record.createdAt ? [['Submitted',new Date(record.createdAt).toLocaleString('en-PH',{timeZone:'Asia/Manila',dateStyle:'medium',timeStyle:'short'})]] : []),
    ['Borrowing purpose',request.purpose],
    ...(record.available === undefined ? [] : [['Currently available',record.available]]),
  ]
  return <section className="loan-review-summary" aria-label="Original faculty request">
    <h3>Faculty request</h3>
    <dl>{facts.map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}</dl>
  </section>
}

function ScheduleFields({ record = {}, minimum, pickup = true }) {
  return <>
    <p className="ws-hint">Use Philippine time (UTC+8) for pickup and returns.</p>
    {pickup && <div className="ws-pair">
      <Field type="date" name="start" label="Pickup date" value={record.start || minimum} min={minimum}/>
      <Field type="time" name="startTime" label="Pickup time" value={record.startTime} optional={!minimum && !record.startTime}/>
    </div>}
    <div className="ws-pair">
      <Field type="date" name="due" label="Return by date" value={record.due || minimum} min={minimum}/>
      <Field type="time" name="dueTime" label="Return by time" value={record.dueTime} optional={!minimum && !record.dueTime}/>
    </div>
  </>
}

function ReviewFields({ r }) {
  const pending = r.status === 'Pending'
  const [action,setAction] = useState(pending ? 'approve' : 'update')
  const editing = action === 'update'
  const editable = pending || r.status === 'Borrowed'
  const reviewer = reviewedBy(r)
  const optionalMessage = action === 'approve' || editing
  return <>
    <RequestedTerms record={r}/>
    {reviewer && <p>Reviewed by {reviewer}</p>}
    {!editable ? <div className="ws-record"><strong>{r.status}</strong>{r.decision && <small>{r.decision}</small>}</div> : <>
      {pending && <Field name="action" label="Decision" value={action}
        options={[['approve','Approve loan'],['update','Update terms and keep pending'],['delay','Keep pending and send update'],['reject','Reject request']]}
        onChange={event => setAction(event.target.value)}/>}
      {optionalMessage && <>
        {pending && <Field name="quantity" label={editing ? 'Proposed quantity' : 'Approved quantity'} type="number" min="1" max="1000000" value={r.quantity}/>}
        <ScheduleFields record={r} pickup={pending}/>
        {pending && editing && <Field name="purpose" label="Borrowing purpose" type="textarea" value={r.purpose} maxLength={600}/>}
      </>}
      <Field name="reason" label={optionalMessage ? 'Message to faculty (optional)' : 'Message to faculty'}
        type="textarea" maxLength={600} optional={optionalMessage}/>
      <p className="ws-hint">{action === 'delay' ? 'The request stays pending. Your message will appear in the faculty member’s inbox.'
        : 'Updates will appear in the faculty member’s inbox.'}</p>
    </>}
  </>
}

function LoanFields({ mode, r }) {
  const [problem, setProblem] = useState(false)
  const earliestPickup = mode === 'borrow' ? manilaDate() : undefined
  if (mode === 'review') return <ReviewFields r={r}/>
  if (mode === 'edit-request') return <>
    <ScheduleFields record={r}/>
    <Field name="purpose" label="Borrowing purpose" type="textarea" value={r.purpose} maxLength={600}/>
  </>
  if (mode === 'return') return <>
    <p className="ws-hint">Returning {r.quantity} unit(s). Record any damaged or missing units so only usable equipment goes back into stock.</p>
    <div onChange={e => { const f = e.target.form; setProblem(Number(f.elements.damaged.value) + Number(f.elements.missing.value) > 0) }} className="ws-pair">
      <Field name="damaged" label="Damaged units" type="number" min="0" max={r.quantity} value={0}/>
      <Field name="missing" label="Missing units" type="number" min="0" max={r.quantity} value={0}/></div>
    <Field name="notes" label={problem ? 'Incident details' : 'Return notes (optional)'} type="textarea" optional={!problem}/>
  </>
  if (mode === 'incident') return <>
    <p className="ws-hint">{r.damaged} damaged · {r.missing} missing. {r.notes}</p>
    <Field name="fine" label="Fine in PHP (0 to waive)" type="number" min="0" step="0.01" value={0}/>
    <Field name="reason" label="Decision and policy basis" type="textarea"/>
  </>
  return <>
    <Field name="quantity" label={'Quantity (available: ' + r.available + ')'} type="number" min="1" max={r.available} value={1}/>
    <ScheduleFields minimum={earliestPickup}/>
    <Field name="purpose" label="Borrowing purpose" type="textarea" maxLength={600}/>
  </>
}
function MovementFields({ r }) {
  const [type, setType] = useState('STOCK_IN')
  const options = [['STOCK_IN','Receive stock'],['DAMAGE','Record damage'],['ADJUSTMENT','Correct balance']]
  if (r.kind === 'supply') options.push(['STOCK_OUT','Release supplies'])
  return <>
    <Field name="type" label="Movement" options={options} onChange={e => setType(e.target.value)}/>
    {type === 'ADJUSTMENT' && <Field name="direction" label="Adjustment" options={[['increase','Increase balance'],['decrease','Decrease balance']]}/>}
    <Field name="quantity" label="Quantity" type="number" min="1" value={1}/>
    <Field name="remarks" label="Reason" type="textarea"/>
  </>
}

function createOperationId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // Local-network HTTP previews expose getRandomValues but may omit randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-')
}

export function Editor({ mode, record: r, directory, role, save, close }) {
  const dialog = useRef(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [recovery, setRecovery] = useState(null)
  const [operationId] = useState(createOperationId)
  const [serverBlock,setServerBlock] = useState('')
  const readOnlyReview = mode === 'review' && !['Pending','Borrowed'].includes(r.status)
  const deletingAccount = mode === 'delete-account'
  const deletingRequest = mode === 'delete-request'
  const changingAccess = deletingAccount || mode === 'deactivate-account'
  let blocked = deletingRequest ? requestDeletionBlock(r) : ''
  if (changingAccess && r.openRequests) blocked = 'This account has pending requests or active loans.'
  else if (deletingAccount && r.openIncident) blocked = 'This account has an unresolved damage or loss incident.'
  blocked = serverBlock || blocked
  const canForce = Boolean(blocked && (deletingAccount || deletingRequest))
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  async function submit(event) {
    event.preventDefault()
    const force = event.nativeEvent.submitter?.value === 'force-delete'
    if (busy || readOnlyReview || (blocked && !(canForce && force))) return
    const data = new FormData(event.currentTarget)
    const body = Object.fromEntries(data)
    if (canForce && force) body.force = true
    if (r._id && ['account','directory','item'].includes(mode)) body.id = r._id
    for (const field of ['quantity','reorder','damaged','missing']) if (field in body) body[field] = Number(body[field])
    if (mode === 'account') {
      body.approving = Boolean(r.pendingApproval)
      body.active = r.current || body.approving || body.active === 'true'
      if (r.current) body.role = r.role
    }
    if (mode === 'item') {
      if (r._id) body.previous = Object.fromEntries(['available','damaged','missing','borrowed'].map(key => [key, r[key] ?? 0]))
      if (role === 'custodian') {
        const { kind, location, reorder } = body
        body.inventoryDetails = { kind,location,reorder,suppliers:data.getAll('suppliers') }
        delete body.kind
        delete body.location
        delete body.reorder
        delete body.suppliers
      }
    }
    if (mode === 'directory') body.kind = r.kind
    for (const field of ['startTime','dueTime']) if (body[field] === '') delete body[field]
    if (mode === 'borrow') body.itemId = r._id
    if (mode === 'review' && r.status === 'Borrowed') body.action = 'update'
    const editingRequest = mode === 'edit-request' || (mode === 'review' && body.action === 'update')
    if (editingRequest) body.status = r.status
    if (mode === 'edit-request' || mode === 'review') {
      body.previous = { quantity:r.quantity, start:r.start, startTime:r.startTime, due:r.due, dueTime:r.dueTime, purpose:r.purpose }
    }
    if (mode === 'incident') body.fineCents = Math.round(Number(body.fine) * 100)
    const paths = { account: 'accounts', 'deactivate-account':'accounts/' + r._id + '/deactivate',
      'delete-account':'accounts/' + r._id + '/delete', directory: 'directory', item: 'admin-items', movement: 'items/' + r._id + '/movement',
      retire: 'items/' + r._id + '/retire', borrow: 'requests', 'edit-request': 'requests/' + r._id + '/edit',
      'cancel-request': 'requests/' + r._id + '/cancel', 'delete-request': 'requests/' + r._id + '/delete', review: 'requests/' + r._id + (editingRequest ? '/edit' : '/review'),
      return: 'requests/' + r._id + '/return', incident: 'requests/' + r._id + '/incident' }
    setBusy(true)
    setError('')
    try {
      if (mode === 'recovery') {
        const response = await fetch('/api/inventory/accounts/' + r._id + '/recovery', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.message || 'Could not create a recovery code.')
        setRecovery(result)
        setBusy(false)
        return
      }
      const confirmation = decision(mode, r, body)
      if (confirmation && !await confirmChange(confirmation, dialog.current)) {
        setBusy(false)
        return
      }
      if (dialog.current?.open) await save(paths[mode], { ...body, operationId })
    }
    catch (err) {
      if (err.code === 'force_delete_required' && (deletingAccount || deletingRequest)) setServerBlock(err.message)
      else setError(err.message)
      setBusy(false)
    }
  }
  return <dialog className="ws-dialog" data-mode={mode} ref={dialog} aria-labelledby="editor-title" onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <form onSubmit={submit}>
      <header><div><h2 id="editor-title">{editorTitle(mode,r)}</h2>{(r.itemName || (['movement','borrow','retire'].includes(mode) && r.name)) && <p>{r.code} · {r.itemName || r.name}</p>}</div>
        <button type="button" className="ws-close" aria-label="Close dialog" disabled={busy} onClick={close}><Icon name="close" size={18}/></button></header>
      <div className="ws-fields" aria-busy={busy}>
        {mode === 'account' && <AccountFields r={r}/>}
        {changingAccess && <>
          <p className="ws-record"><strong>{r.username || r.fullName}</strong><small>{r.email}</small></p>
          <p className="ws-hint">{blocked || (deletingAccount
            ? 'This permanently removes the account and signs the person out. Borrowing records and stock history stay available.'
            : 'This signs the person out and blocks sign-in. You can reactivate the account from Edit.')}</p>
          {canForce && <p className="ws-hint">Force delete permanently removes this account and cancels any pending requests. Outstanding equipment and incidents go to Deletion follow-up.</p>}
        </>}
        {mode === 'recovery' && <div className="ws-field">
          <p>Verify the request and reply only to the registered address, {r.email}.</p>
          {recovery ? <><label htmlFor="recovery-code">One-time recovery code</label>
            <input id="recovery-code" value={recovery.code} readOnly onFocus={event => event.target.select()} />
            <p>This code expires in 30 minutes. Reply to the verified request or open a draft addressed to {recovery.email}.</p>
            <a className="ws-btn" href={'mailto:' + encodeURIComponent(recovery.email).replace('%40', '@') +
              '?subject=Stockroom%20password%20recovery&body=' + encodeURIComponent(
                'Your one-time Stockroom recovery code is ' + recovery.code +
                '. It expires in 30 minutes. On the Stockroom sign-in page, choose Forgot password, then Enter recovery code to set your new password.'
              )}>Open reply draft</a>
          </> : <p>Creating a code replaces any earlier code for this account.</p>}
        </div>}
        {mode === 'directory' && <DirectoryFields r={r}/>}
        {mode === 'item' && <InventoryFields r={r} directory={directory} showDetails={role === 'custodian'}/>}
        {mode === 'movement' && <MovementFields r={r}/>}
        {mode === 'retire' && <><p className="ws-hint">The item will leave active inventory. You can still find its record under Archived items and see its movements in Stock history.</p>
          <Field name="reason" label="Reason for deletion" type="textarea"/></>}
        {mode === 'cancel-request' && <p className="ws-hint">Cancel your pending request for {r.itemName}? You can submit a new request from Request equipment.</p>}
        {deletingRequest && <>
          <p className="ws-hint">{blocked || 'This removes the request from lists and reports and preserves stock movement history.'}</p>
          {canForce && <p className="ws-hint">Force delete removes the request from the regular list. Any outstanding equipment or incident stays in Deletion follow-up for Stockroom staff.</p>}
        </>}
        {['borrow','review','return','incident','edit-request'].includes(mode) && <LoanFields mode={mode} r={r}/>}
        {error && <p className="ws-error" role="alert">{error}</p>}
      </div>
      <footer className="modal-actions"><button className="ws-btn" type="button" disabled={busy} onClick={close}>{(blocked && !canForce) || readOnlyReview ? 'Close' : recovery ? 'Done' : mode === 'cancel-request' ? 'Keep request' : 'Cancel'}</button>
        {canForce && <button type="submit" value="force-delete" className="ws-btn primary" data-danger="true" disabled={busy}>{busy ? 'Deleting…' : 'Force delete'}</button>}
        {!recovery && !blocked && !readOnlyReview && <button className="ws-btn primary" data-danger={['delete-request','cancel-request','delete-account','deactivate-account'].includes(mode) || undefined} disabled={busy}>{busy ? 'Saving…' : mode === 'account' && r.pendingApproval ? 'Approve and activate' : ({recovery:'Create recovery code',borrow:'Submit request',review:'Save review',return:'Record return',retire:'Continue','edit-request':'Save changes','deactivate-account':'Deactivate account','delete-account':'Delete account','delete-request':'Delete request','cancel-request':'Cancel request'})[mode] || 'Save'}</button>}</footer>
    </form>
  </dialog>
}
