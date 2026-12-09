export const manilaDate = (now = Date.now()) => new Date(Number(now) + 8 * 3600000).toISOString().slice(0,10)

export function loanStatus(request, today) {
  return request.status === 'Borrowed' && request.due && request.due < today ? 'Overdue' : request.status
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
