import { useEffect, useState } from 'react'
import { manilaMinute } from '../../../shared/loan-status.js'
import { Icon } from '../../components/Icons.jsx'

export function useLoanClock() {
  const [minute,setMinute] = useState(manilaMinute)
  useEffect(() => {
    const update = () => setMinute(manilaMinute())
    const timer = window.setInterval(update,10000)
    window.addEventListener('focus',update)
    return () => { window.clearInterval(timer); window.removeEventListener('focus',update) }
  },[])
  return minute
}

export function Table({ columns, rows, empty, report = false }) {
  if (!rows.length) return <div className="ws-empty"><Icon name="box" size={27}/><p>{empty}</p></div>
  return <div className={report ? "ws-scroll ws-report-table" : "ws-scroll ws-record-table"} role="region" aria-label={columns.join(', ')} tabIndex={0}><table role="table">
    <thead role="rowgroup"><tr role="row">{columns.map(c => <th key={c} scope="col" role="columnheader">{c}</th>)}</tr></thead>
    <tbody role="rowgroup">{rows.map(([key,...cells]) => <tr key={key} role="row">{cells.map((cell,i) => <td key={columns[i]} role="cell" data-label={columns[i]}>{cell ?? '—'}</td>)}</tr>)}</tbody>
  </table></div>
}
export function Status({ children, label = children }) {
  return <span className="ws-status" data-status={children}>{label}</span>
}
export function ItemLabel({ name, code, detail }) {
  return <div className="ws-record"><strong>{name}</strong>{code && <small>{code}</small>}{detail && <small>{detail}</small>}</div>
}
export function reviewedBy({ reviewedBy,reviewedByName,reviewedByRole }) {
  const name = reviewedByName || reviewedBy
  const role = { admin:'Admin',custodian:'Custodian' }[reviewedByRole]
  return name && (role ? name + ' (' + role + ')' : name)
}
const actionIcons = { Approve: 'check', Deactivate: 'lock', Recovery: 'lock', Edit: 'edit', Stock: 'layers', Delete: 'archive', Request: 'plus', Cancel: 'close', Review: 'clipboard', Return: 'return', 'Record return':'return', 'Review incident': 'alert' }
export function Action({ children, onClick, danger, disabled, title }) {
  return <button className="ws-action" data-danger={danger} onClick={onClick} disabled={disabled} title={title}>
    <Icon name={actionIcons[children]} size={15} />{children}
  </button>
}
export function Search({ search, onChange, placeholder }) {
  return <label className="ws-search"><span className="sr-only">{placeholder}</span><Icon name="search" size={18}/><input type="search" value={search} onChange={e => onChange(e.target.value)} placeholder={placeholder}/></label>
}
export const matches = (term,...values) => values.some(v => String(v ?? '').toLowerCase().includes(term.trim().toLowerCase()))

export function TrackerCards({ stages, totals, selected, onSelect, label, controls }) {
  return <div className="status-trackers" role="group" aria-label={label}>
    {stages.map(({status,label,icon,tone}) => <button className="status-tracker" type="button" key={status} data-tone={tone}
      aria-pressed={selected === status} aria-controls={controls} onClick={() => onSelect(status)}>
      <span className="status-tracker-icon"><Icon name={icon} size={20} /></span>
      <span>{label}</span><strong>{totals[status].toLocaleString()}</strong>
    </button>)}
  </div>
}
