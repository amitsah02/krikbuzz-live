import axios from 'axios'

// During local development Vite proxies /api, so backend CORS settings need not be changed.
const baseURL = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '')
const api = axios.create({ baseURL, timeout: 20000 })
const STORAGE_KEY = 'krikbuzz.session'

export function readSession() {
  try {
    const value = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null')
    return value?.token && value?.user ? value : null
  } catch { return null }
}

export function saveSession(session) {
  try {
    if (session) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session))
    else sessionStorage.removeItem(STORAGE_KEY)
  } catch { /* Private browsing may disable storage; the in-memory session still works. */ }
}

let activeToken = readSession()?.token || null
export function setActiveToken(token) { activeToken = token }

api.interceptors.request.use(config => {
  if (activeToken && !config.url.startsWith('/api/auth/')) config.headers.Authorization = `Bearer ${activeToken}`
  return config
})
api.interceptors.response.use(response => response, error => {
  if (error.response?.status === 401 && activeToken && error.config?.headers?.Authorization === `Bearer ${activeToken}`) {
    activeToken = null
    saveSession(null)
    window.dispatchEvent(new Event('krikbuzz:session-expired'))
  }
  return Promise.reject(error)
})

export function errorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (!error.response) return 'Unable to connect to the server. Please check your connection and try again.'
  if (error.response.status === 429) {
    const wait = error.response.headers?.['retry-after']
    return wait ? `Too many requests. Try again in ${wait} seconds.` : 'Too many requests. Please wait before trying again.'
  }
  return error.response.data?.error || fallback
}

export default api
