const paths = {
  arrow: <><path d="M5 12h14m-6-6 6 6-6 6" /></>, back: <><path d="M19 12H5m6 6-6-6 6-6" /></>, chevron: <><path d="m9 18 6-6-6-6" /></>, down: <><path d="m6 9 6 6 6-6" /></>,
  bolt: <><path d="m13 2-9 11h7l-1 9 10-12h-7l1-8Z" /></>, trophy: <><path d="M8 21h8m-4-4v4M7 4h10v7a5 5 0 0 1-10 0V4Zm0 2H4v3a3 3 0 0 0 3 3m10-6h3v3a3 3 0 0 1-3 3" /></>,
  chat: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.7-3.4A7.5 7.5 0 1 1 20 11.5Z" /></>, chart: <><path d="M4 19V5m0 14h16M8 15l4-5 3 2 4-6" /></>,
  sparkle: <><path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Zm7 15 .6 1.4L21 19l-1.4.6L19 21l-.6-1.4L17 19l1.4-.6L19 17Z" /></>,
  send: <><path d="m21 3-8 18-2.5-7.5L3 11l18-8Zm-10.5 10.5L21 3" /></>, clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14-5L4 8m0-5v5h5M4 13a8 8 0 0 0 14 5l2-2m0 5v-5h-5" /></>, user: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0" /></>,
  shield: <><path d="m12 2 8 4v6c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6l8-4Z"/><path d="m9 12 2 2 4-4"/></>, ball: <><circle cx="12" cy="12" r="9"/><path d="M8 4c2 2 3 5 3 8s-1 6-3 8m8-16c-2 2-3 5-3 8s1 6 3 8" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4" /></>, pin: <><path d="M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11Z"/><circle cx="12" cy="10" r="2.5"/></>,
  menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>, close: <><path d="M5 5 19 19M19 5 5 19" /></>, logout: <><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m6-4 4-4-4-4m4 4H9" /></>
}
export default function Icon({ name, size = 20, className = '' }) {
  return <svg aria-hidden="true" className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name] || paths.ball}</svg>
}
