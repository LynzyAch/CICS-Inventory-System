export const navigation = [
  ['Features', '#features'],
  ['Categories', '#categories'],
  ['Who it’s for', '#about'],
  ['FAQ', '#faq'],
  ['Contact', '#support'],
]

export const features = [
  { icon: 'box', tone: 'sky', title: 'Real-time item tracking', text: 'See the current location, quantity, condition, and availability of each item.' },
  { icon: 'return', tone: 'ice', title: 'Borrow and return logging', text: 'Keep a record of loan dates, approvals, returns, and changes in item condition.' },
  { icon: 'alert', tone: 'navy', title: 'Low-stock alerts', text: 'See low-stock flags when quantities reach the reorder level.' },
  { icon: 'search', tone: 'ice', title: 'Search and filter', text: 'Find items by product ID, category, or location, and narrow results by status.' },
  { icon: 'chart', tone: 'sky', title: 'Reports and export', text: 'Generate inventory and borrowing reports, then download them as CSV files for Excel.' },
  { icon: 'shield', tone: 'navy', title: 'Role-based access', text: 'Admins, custodians, and faculty each see the tools they’re allowed to use.' },
]

export const sampleStats = [
  { label: 'Total items', value: 124, icon: 'layers', tone: 'total' },
  { label: 'Items available', value: 103, icon: 'check', tone: 'available' },
  { label: 'Currently borrowed', value: 17, icon: 'return', tone: 'borrowed' },
  { label: 'Items needing repair', value: 4, icon: 'alert', tone: 'repair' },
]

export const categories = [
  { icon: 'projector', title: 'Classroom equipment', text: 'Projectors, loaner laptops, document cameras, and portable speakers.' },
  { icon: 'box', title: 'Robotics equipment', text: 'Robotic arm kits and multimeters for lab work.' },
  { icon: 'layers', title: 'Consumable supplies', text: 'Batteries, whiteboard markers, and cables.' },
]

export const audiences = [
  { icon: 'shield', name: 'Admin', summary: 'Manage accounts and inventory, review borrowing requests, and track stock levels in reports.' },
  { icon: 'clipboard', name: 'Custodian', summary: 'Manage inventory and loans, review damage or loss, and generate stock reports.' },
  { icon: 'faculty', name: 'User (Faculty)', summary: 'Request equipment for classes and labs, check due dates, and record returns.' },
]

export const sampleActivity = [
  { icon: 'return', item: 'Robotic arm kit', detail: 'Returned in usable condition', status: 'Returned', tone: 'available' },
  { icon: 'calendar', item: 'Digital projector', detail: 'Approved for a faculty loan', status: 'Borrowed', tone: 'borrowed' },
  { icon: 'alert', item: 'Whiteboard marker set', detail: 'Reached its reorder level', status: 'Low stock', tone: 'repair' },
]

export const faqs = [
  { question: 'How long can equipment be borrowed?', answer: 'Faculty propose pickup and return dates when they submit a request. A Custodian or Admin confirms the loan period based on availability and department policy.' },
  { question: 'What happens if an item is damaged or missing?', answer: 'Report the damage or loss on the loan when recording the return. An Admin or Custodian reviews the incident and may record a fine under college policy.' },
  { question: 'Who approves borrowing requests?', answer: 'Either a Custodian or an Admin can approve or reject a faculty request. The confirmed dates appear under Requests & loans.' },
  { question: 'Who can request equipment?', answer: 'Verified college faculty can make requests in Stockroom. Students should ask their instructor to coordinate equipment for class or lab use.' },
]

export const institution = {
  college: 'College of Information and Computing Sciences',
  university: 'Zamboanga Peninsula Polytechnic State University',
  collegePage: 'https://zppsu.edu.ph/bachelor-programs/cics/',
  email: 'zppsu@zppsu.edu.ph',
}