const ringColors = ['#74dbfc', '#a2aaf6', '#eaa878', '#8292aa']

export function StockChart({ title, groups, unit, scope, donut = false }) {
  const total = groups.reduce((sum, [, value]) => sum + value, 0)
  let position = 0
  const segments = (donut ? groups : []).flatMap(([, value], index) => {
    if (!value) return []
    const start = position
    position += value / total * 100
    return ringColors[index] + ' ' + start + '% ' + position + '%'
  })
  return <figure className="report-chart">
    <figcaption>{title}</figcaption>
    <p>{total.toLocaleString()} {total === 1 ? unit : unit + 's'} · {scope}</p>
    <div className={donut ? 'chart-donut-layout' : undefined}>
    {donut && <div className="chart-donut" aria-hidden="true"
      style={segments.length ? {background: 'conic-gradient(' + segments.join(',') + ')'} : undefined}>
      <span><strong>{total.toLocaleString()}</strong><small>{total === 1 ? unit : unit + 's'}</small></span>
    </div>}
    <ul>{groups.map(([label, value], index) => <li key={label}>
      <span>{donut && <i className="chart-key" style={{background: ringColors[index]}} aria-hidden="true" />}{label}</span>{!donut && <span className="chart-track" aria-hidden="true"><i data-tone={index} style={{width: (total ? value / total * 100 : 0) + '%'}}/></span>}
      <strong>{value.toLocaleString()}</strong>
    </li>)}</ul></div>
  </figure>
}
