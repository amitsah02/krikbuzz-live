import { useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import api from '../services/api'

const endpoint = '/api/matches/demo/push'

export default function WicketAlerts({ user }) {
  const [until, setUntil] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  const key = 'krikbuzz.alerts.' + user?._id
  useEffect(() => {
    if (!user || !supported) return
    let active = true
    navigator.serviceWorker.getRegistration().then(async registration => {
      const subscription = await registration?.pushManager.getSubscription()
      const expires = Number(localStorage.getItem(key))
      if (active && subscription && expires > Date.now()) setUntil(expires)
    }).catch(() => {})
    return () => { active = false }
  }, [user, key, supported])
  useEffect(() => {
    if (!until) return
    const timer = setTimeout(() => setUntil(0), Math.max(0, until - Date.now()))
    return () => clearTimeout(timer)
  }, [until])
  if (!supported || !user) return null

  async function toggle() {
    setBusy(true)
    setMessage('')
    try {
      if (!until && await Notification.requestPermission() !== 'granted') {
        setMessage('Allow notifications in browser settings to receive wickets.')
        return
      }
      const registration = await navigator.serviceWorker.getRegistration()
      if (!registration?.active) throw new Error('Service worker unavailable')
      const manager = registration.pushManager
      const previous = await manager.getSubscription()
      if (until) {
        await api.delete(endpoint)
        setUntil(0)
        localStorage.removeItem(key)
        await previous?.unsubscribe()
      } else {
        const { data } = await api.get(endpoint)
        const subscription = previous || await manager.subscribe({
          userVisibleOnly: true, applicationServerKey: data.publicKey
        })
        const response = await api.put(endpoint, subscription.toJSON())
        const expires = Date.parse(response.data.expiresAt)
        setUntil(expires)
        localStorage.setItem(key, String(expires))
      }
    } catch {
      setMessage('Could not update alerts. Check your connection and notification settings.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-slate-600">
    <button type="button" className="action-secondary" disabled={busy} onClick={toggle} aria-pressed={!!until}>
      {until ? <BellOff size={16}/> : <Bell size={16}/>}
      {until ? 'Stop wicket alerts' : 'Wicket alerts · 30 min'}
    </button>
    <span role="status">{message || (until ? 'On until ' + new Date(until).toLocaleTimeString() : 'Get demo wickets even with this tab closed.')}</span>
  </div>
}
