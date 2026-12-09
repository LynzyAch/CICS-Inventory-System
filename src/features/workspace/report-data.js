import { borrowingStatuses } from '../../../shared/report-options.js'
import { historyGroups } from '../../../shared/stock-history.js'
import { manilaDate } from '../../../shared/loan-status.js'

const inventoryFields = ['Available','Borrowed','Damaged','Missing']
const money = new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'})

export function summarizeReport({ type, columns, rows }) {
  const value = (row, label) => row[columns.indexOf(label)]
  const sum = label => rows.reduce((total,row) => total + (Number(value(row,label)) || 0), 0)
  const countBy = label => {
    const counts = new Map()
    for (const row of rows) {
      const key = value(row,label)
      counts.set(key,(counts.get(key) || 0) + 1)
    }
    return counts
  }

  if (type === 'inventory') {
    const groups = inventoryFields.map(label => [label,sum(label)])
    return { title:'Units by condition', unit:'unit', groups,
      metrics:[['Item records',rows.length], ...groups.map(([label,count]) => [label + ' units',count])] }
  }

  if (type === 'borrowing') {
    const counts = countBy('Status')
    const overdue = counts.get('Overdue') || 0
    return { title:'Requests by status', unit:'request',
      groups:borrowingStatuses.map(status => [status,counts.get(status) || 0]),
      metrics:[['Requests',rows.length],['Active loans',(counts.get('Borrowed') || 0) + overdue],
        ['Overdue loans',overdue],['Recorded fines',money.format(sum('Fine (PHP)'))]] }
  }

  const counts = countBy('Category')
  const groups = historyGroups.filter(group => group.id !== 'all' && (group.id !== 'other' || counts.has(group.label)))
    .map(group => [group.label,counts.get(group.label) || 0])
  return { title:'Movements by category', unit:'transaction', groups,
    metrics:[['Transactions',rows.length], ['Stock in & out',counts.get('Stock in & out') || 0],
      ['Loans & returns',counts.get('Loans & returns') || 0], ['Damage & loss',counts.get('Damage & loss') || 0]] }
}

function csvField(cell) {
  const value = String(cell ?? '')
  const escaped = typeof cell === 'string' && /^[\s\uFEFF]*[=+@\-\uFF1D\uFF0B\uFF20\uFF0D]|^[\t\r\n]/u.test(value)
    ? "'" + value : value
  return '"' + escaped.replaceAll('"','""') + '"'
}

export function downloadReport(report) {
  const csv = [report.columns,...report.rows].map(row => row.map(csvField).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8;'}))
  const link = document.createElement('a')
  link.href = url
  link.download = 'stockroom-' + report.type + '-' + manilaDate(new Date(report.generatedAt)) + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url),1000)
}
