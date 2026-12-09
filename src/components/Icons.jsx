const shapes = {
  pin: <><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2"/></>,
  dashboard: <><rect x="3" y="3" width="8" height="8" rx="1"/><rect x="14" y="3" width="7" height="8" rx="1"/><rect x="3" y="14" width="8" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
  profile: <><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></>,
  search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>,
  back: <path d="M20 12H5m6-6-6 6 6 6"/>,
  chart: <><path d="M4 3v17h17M8 16v-4m5 4V6m5 10v-7"/></>,
  users: <><circle cx="10" cy="8" r="3.5"/><path d="M3 20v-2a7 7 0 0 1 14 0v2m-1-15a3.5 3.5 0 0 1 0 7m3 2a5 5 0 0 1 2 4v2"/></>,
  logout: <path d="M10 4H4v16h6m-1-8h12m-4-4 4 4-4 4"/>,
  download: <path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>,
  edit: <><path d="m14 6 4 4M4 20l5-1L20 8a2.8 2.8 0 0 0-4-4L5 15z"/></>,
  archive: <><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v12h14V8m-10 4h6"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></>,
  return: <path d="m8 5-5 5 5 5m-4-5h10a6 6 0 1 1 0 12" />,
  file: <><path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/></>,
  alert: <><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3h.01"/></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2" /></>,
  eye: <><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" /><circle cx="12" cy="12" r="2.5" /></>,
  'eye-off': <><path d="m3 3 18 18M10.6 6.1c.5-.1.9-.1 1.4-.1 6.5 0 10 6 10 6s-1 1.7-2.9 3.2m-2.8 1.7A9.8 9.8 0 0 1 12 18C5.5 18 2 12 2 12s1.2-2 3.5-3.6" /></>,

  box: <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="m4 7.5 8 4.5 8-4.5M12 12v9m-4-15.75 8 4.5" /></>,
  layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18m-12 5 2 2 4-4" /></>,
  clipboard: <><rect x="8" y="3" width="8" height="4" rx="1" /><path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2m-8 8 2 2 5-5" /></>,
  history: <><path d="M3 12a9 9 0 1 1 2.7 6.4M3 4v8h8m1-5v5l3 2" /></>,
  projector: <><rect x="3" y="7" width="18" height="11" rx="2" /><circle cx="15.5" cy="12.5" r="2.5" /><path d="M7 11h2m-2 3h2M6 18v2m12-2v2" /></>,
  shield: <><path d="m12 22 1.2-.7c3.7-2.2 6.8-4.5 6.8-9.3V5l-8-3-8 3v7c0 4.8 3.1 7.1 6.8 9.3l1.2.7Z" /><path d="m9 12 2 2 4-4" /></>,
  faculty: <><path d="m2 9 10-5 10 5-10 5-10-5Zm4 2.2v5.3c3.6 2.8 8.4 2.8 12 0v-5.3M22 9v5" /></>,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  play: <path d="m9 5 11 7-11 7V5Z" />,
  check: <path d="m5 12 4 4L19 6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  reset: <><path d="M3 11a9 9 0 1 1 3 7M3 4v7h7" /></>,
}

export function Icon({ name, size = 22, ...props }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {shapes[name]}
    </svg>
  )
}
