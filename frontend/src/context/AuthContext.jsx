import { createContext, useContext, useEffect, useState } from 'react'
import * as authService from '../services/authService'
import { readSession, saveSession, setActiveToken } from '../services/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readSession)
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    const onExpired = () => {
      setActiveToken(null)
      saveSession(null)
      setSession(null)
      setExpired(true)
    }
    let timer
    // This timer updates the UI only. The server still verifies every JWT.
    if (session?.token) {
      try {
        const payload = session.token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')
        const expires = JSON.parse(atob(payload)).exp * 1000
        if (Number.isFinite(expires)) timer = setTimeout(onExpired, Math.max(0, expires - Date.now()))
      } catch { /* The next authenticated response handles invalid credentials. */ }
    }
    window.addEventListener('krikbuzz:session-expired', onExpired)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('krikbuzz:session-expired', onExpired)
    }
  }, [session])

  function logout() {
    setSession(null)
    setActiveToken(null)
    saveSession(null)
    setExpired(false)
  }
  async function authenticate(action, credentials) {
    const result = await action(credentials)
    const next = { token: result.token, user: result.user }
    setSession(next)
    setActiveToken(next.token)
    saveSession(next)
    setExpired(false)
    return next.user
  }
  const login = credentials => authenticate(authService.login, credentials)
  const signup = credentials => authenticate(authService.signup, credentials)
  return <AuthContext.Provider value={{ user: session?.user || null, token: session?.token || null, expired, login, signup, logout }}>
    {children}
  </AuthContext.Provider>
}

// The hook intentionally lives beside its provider to keep the auth contract in one place.
// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used within AuthProvider')
  return value
}
