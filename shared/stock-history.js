export const historyGroups = [
  { id: 'all', label: 'All transactions', icon: 'history' },
  { id: 'stock', label: 'Stock in & out', icon: 'box' },
  { id: 'loans', label: 'Loans & returns', icon: 'return' },
  { id: 'adjustments', label: 'Adjustments', icon: 'layers' },
  { id: 'incidents', label: 'Damage & loss', icon: 'alert' },
  { id: 'records', label: 'Item records', icon: 'clipboard' },
  { id: 'other', label: 'Other', icon: 'file' },
]

const outcomes = {
  opening: ['stock', 'Opening balance', 'Received', 'positive'],
  receipt: ['stock', 'Stock receipt', 'Received', 'positive'],
  issue: ['stock', 'Stock release', 'Released', 'info'],
  loan: ['loans', 'Equipment checkout', 'Checked out', 'info'],
  return: ['loans', 'Equipment return', 'Returned', 'positive'],
  increase: ['adjustments', 'Stock adjustment', 'Increased', 'positive'],
  decrease: ['adjustments', 'Stock adjustment', 'Decreased', 'pending'],
  adjustment: ['adjustments', 'Stock adjustment', 'Adjusted', 'info'],
  damage: ['incidents', 'Damage recorded', 'Damaged', 'danger'],
  loss: ['incidents', 'Loss recorded', 'Missing', 'danger'],
  damageAndLoss: ['incidents', 'Damage and loss recorded', 'Damaged & missing', 'danger'],
  edit: ['records', 'Item details edited', 'Updated', 'info'],
  retire: ['records', 'Item retired', 'Archived', 'neutral'],
  other: ['other', 'Stock movement', 'Recorded', 'neutral'],
}

function outcome(t) {
  switch (t.type) {
    case 'STOCK_IN':
      if (t.requestId) return 'return'
      return ['Opening balance','Opening sample inventory'].includes(t.remarks) ? 'opening' : 'receipt'
    case 'STOCK_OUT':
      return t.requestId ? 'loan' : 'issue'
    case 'ADJUSTMENT':
      return t.availableChange > 0 ? 'increase' : t.availableChange < 0 ? 'decrease' : 'adjustment'
    case 'DAMAGE':
      return 'damage'
    case 'LOSS':
      return 'loss'
    case 'RETIRE':
      return 'retire'
    case 'EDIT':
      if (t.damagedChange > 0 && t.missingChange > 0) return 'damageAndLoss'
      if (t.damagedChange > 0) return 'damage'
      if (t.missingChange > 0) return 'loss'
      return t.availableChange || t.damagedChange || t.missingChange ? 'adjustment' : 'edit'
    default:
      return 'other'
  }
}

export function describeMovement(transaction) {
  const [group, movement, status, tone] = outcomes[outcome(transaction)]
  const quantity = transaction.type === 'ADJUSTMENT'
    ? transaction.availableChange ?? transaction.quantity
    : transaction.quantity
  return {
    ...transaction, group, movement, status, tone, quantity,
    changes: [
      ['Available', transaction.availableChange],
      ['Damaged', transaction.damagedChange],
      ['Missing', transaction.missingChange],
    ].filter(([, value]) => value),
  }
}
