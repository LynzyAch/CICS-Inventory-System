import { useState } from 'react'
import { Icon } from '../../components/Icons.jsx'
import './admin-directory.css'

const groups = [
  { kind: 'category', label: 'Categories', singular: 'category', icon: 'layers', description: 'Group inventory by type.' },
  { kind: 'location', label: 'Storage locations', singular: 'location', icon: 'pin', description: 'Find where items are stored.' },
  { kind: 'supplier', label: 'Suppliers', singular: 'supplier', icon: 'box', description: 'Find vendors and their contact details.' },
]

const detailsByKind = {
  category: [['description', 'Description']],
  location: [['roomCode', 'Room code']],
  supplier: [['contactPerson', 'Contact'], ['phone', 'Phone'], ['email', 'Email'], ['address', 'Address']],
}

function RecordCard({ record, group, items, edit }) {
  const details = detailsByKind[group.kind].filter(([key]) => record[key])
  return (
    <article className="directory-record">
      <header>
        <span className="directory-icon"><Icon name={group.icon} size={20} /></span>
        <h3>{record.name}</h3>
      </header>
      {details.length > 0 && <dl className="directory-details">
        {details.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>
          {key === 'email' ? <a href={'mailto:' + record[key]}>{record[key]}</a> : record[key]}
        </dd></div>)}
      </dl>}
      <details className="directory-items">
        <summary><Icon name="box" size={16} />{items.length} linked {items.length === 1 ? 'item' : 'items'}</summary>
        {items.length ? <ul>{items.map(item => <li key={item._id}>
          <strong>{item.name}</strong><small>{item.code} · {item.available.toLocaleString()} available</small>
        </li>)}</ul> : <p>No active inventory links yet.</p>}
      </details>
      <footer><button className="ws-action" type="button" onClick={edit} aria-label={'Edit ' + record.name}>
        <Icon name="edit" size={15} />Edit
      </button></footer>
    </article>
  )
}

export function AdminDirectory({ data, open }) {
  const [kind, setKind] = useState('category')
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState('name')
  const group = groups.find(entry => entry.kind === kind)
  const records = data.directory.filter(record => record.kind === kind)
  const search = query.trim().toLowerCase()
  const byRecord = new Map()
  for (const item of data.items) {
    if (item.archived) continue
    const ids = kind === 'supplier' ? item.suppliers ?? [] : [item[kind]]
    for (const id of ids) {
      if (!byRecord.has(id)) byRecord.set(id, [])
      byRecord.get(id).push(item)
    }
  }
  const visible = records.filter(record => [record.name, ...detailsByKind[kind].map(([key]) => record[key])]
    .some(value => value?.toLowerCase().includes(search)))
  visible.sort((a,b) => {
    const byName = a.name.localeCompare(b.name)
    return order === 'linked' ? (byRecord.get(b._id)?.length || 0) - (byRecord.get(a._id)?.length || 0) || byName : byName
  })

  return (
    <div className="admin-directory">
      <div className="directory-groups" role="group" aria-label="Directory type">
        {groups.map(entry => <button key={entry.kind} type="button" className="directory-group" data-kind={entry.kind}
          aria-pressed={kind === entry.kind} aria-controls="directory-records"
          onClick={() => { setKind(entry.kind); setQuery('') }}>
          <span className="directory-icon"><Icon name={entry.icon} size={23} /></span>
          <span className="directory-group-name">{entry.label}</span>
          <span className="directory-group-description">{entry.description}</span>
          <strong>{data.directory.filter(record => record.kind === entry.kind).length}</strong>
        </button>)}
      </div>
      <section id="directory-records" aria-labelledby="directory-heading">
        <div className="directory-heading">
          <h2 id="directory-heading">{group.label}</h2>
          <button className="ws-btn primary" type="button" onClick={() => open('directory',{ kind })}>
            <Icon name="plus" size={17} />Add {group.singular}
          </button>
        </div>
        <div className="directory-tools">
          <label className="ws-search"><Icon name="search" size={18} /><span className="sr-only">Search directory</span>
            <input type="search" value={query} onChange={event => setQuery(event.target.value)}
              placeholder={'Search ' + group.label.toLowerCase()} />
          </label>
          <select aria-label="Sort directory" value={order} onChange={event => setOrder(event.target.value)}>
            <option value="name">Name A–Z</option>
            <option value="linked">Most linked items</option>
          </select>
        </div>
        {search && <p className="directory-results" role="status">{visible.length} of {records.length} records</p>}
        {visible.length ? <div className="directory-records" key={kind} data-kind={kind}>
          {visible.map(record => <RecordCard key={record._id} record={record} group={group} items={byRecord.get(record._id) || []}
            edit={() => open('directory',record)} />)}
        </div> : <div className="directory-empty ws-empty">
          <Icon name={search ? 'search' : group.icon} size={28} />
          <p>{search ? 'No records match your search.' : 'No ' + group.label.toLowerCase() + ' yet.'}</p>
          {search && <button type="button" className="ws-btn" onClick={() => setQuery('')}>Clear search</button>}
        </div>}
      </section>
    </div>
  )
}
