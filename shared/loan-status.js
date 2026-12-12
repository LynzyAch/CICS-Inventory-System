export const manilaMinute = (now = Date.now()) => new Date(Number(now) + 8 * 3600000).toISOString().slice(0,16)
export const manilaDate = now => manilaMinute(now).slice(0,10)

export const loanSchedule = (date,time) => date && time ? date + ' ' + time : date || ''

export function deadlineReached(date,time,minute) {
  return Boolean(date) && (time ? date + 'T' + time <= minute : date < minute.slice(0,10))
}

export function loanStatus(request, minute) {
  return request.status === 'Borrowed' && deadlineReached(request.due,request.dueTime,minute) ? 'Overdue' : request.status
}

const dateFormat = new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeZone:'Asia/Manila'})
const timeFormat = new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Manila'})

export function displayLoanSchedule(date,time) {
  if (!date) return '—'
  const value = new Date(date + 'T' + (time || '00:00') + ':00+08:00')
  return (time ? timeFormat : dateFormat).format(value)
}

export function requestDeletionBlock(request) {
  if (request.status === 'Borrowed') return 'Record the equipment return before deleting this active loan.'
  if (request.incident === 'Open') return 'Resolve the open damage or loss incident before deleting this request.'
  return ''
}

export function needsDeletionFollowUp(request) {
  return Boolean(request.forceDeleted || request.borrowerDeletedAt)
    && (request.status === 'Borrowed' || (request.status === 'Returned' && request.incident === 'Open'))
}
