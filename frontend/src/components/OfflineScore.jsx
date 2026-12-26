import { useSyncExternalStore } from 'react'
import Scorecard from './Scorecard'
import Scoreboard from './Scoreboard'

function subscribe(refresh) {
  window.addEventListener('online', refresh)
  window.addEventListener('offline', refresh)
  return () => {
    window.removeEventListener('online', refresh)
    window.removeEventListener('offline', refresh)
  }
}

export default function OfflineScore({ children }) {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine)
  if (online) return <><div>{children}</div></>
  let saved
  try { saved = JSON.parse(localStorage.getItem('krikbuzz.lastScore')) } catch { /* private browsing */ }
  return <><div hidden>{children}</div><main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
    <h1 className="display-font text-2xl font-bold">Krikbuzz Live · Offline</h1>
    {saved?.match?.scoreboard ? <>
      <p role="status">Last saved {new Date(saved.at).toLocaleString()}. Live updates resume when you reconnect.</p>
      <Scoreboard match={saved.match} connection="disconnected" />
      <Scorecard match={saved.match} />
    </> : <p>Connect once to save the demo scorecard on this device.</p>}
  </main></>
}
