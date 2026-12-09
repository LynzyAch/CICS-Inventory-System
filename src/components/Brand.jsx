export function Brand({ href = '/', className = '' }) {
  return (
    <a className={className ? "brand " + className : "brand"} href={href} aria-label="Stockroom home">
      <span className="brand-mark">
        <img src="/cics-logo.jpg" width="46" height="46" alt="" />
      </span>
      <span>Stockroom</span>
    </a>
  )
}
