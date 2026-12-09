import { Icon } from '../../components/Icons.jsx'
import { StockChart } from './ReportChart.jsx'

export function AdminDashboard({ items, balances }) {
  const equipment = items.filter(item => item.kind === 'equipment').length
  const supplies = items.filter(item => item.kind === 'supply').length
  const categories = new Set(items.map(item => item.category).filter(Boolean)).size
  const counts = new Map()
  for (const item of items) counts.set(item.status, (counts.get(item.status) || 0) + 1)
  const statuses = [...counts].sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))

  return (
    <div className="dashboard-content">
      <div className="dashboard-charts">
        <StockChart title="Units by condition" groups={balances} unit="unit" scope="Active inventory" donut />
        <StockChart title="Items by status" groups={statuses} unit="item" scope="Active inventory" />
      </div>
      <section className="dashboard-card dashboard-inventory" aria-labelledby="dashboard-inventory-title">
        <header>
          <h2 id="dashboard-inventory-title"><Icon name="box" size={19} /> Active inventory overview</h2>
          <a href="#inventory">Open inventory <Icon name="arrow" size={15} /></a>
        </header>
        <p>{items.length ? (
          <><strong>{items.length.toLocaleString()} active {items.length === 1 ? 'item' : 'items'}</strong> across {categories.toLocaleString()} {categories === 1 ? 'category' : 'categories'}.</>
        ) : 'No active inventory items.'}</p>
        {items.length > 0 && <dl className="inventory-overview-counts">
          <div><dt>Equipment items</dt><dd>{equipment.toLocaleString()}</dd></div>
          <div><dt>Supply items</dt><dd>{supplies.toLocaleString()}</dd></div>
        </dl>}
      </section>
    </div>
  )
}
