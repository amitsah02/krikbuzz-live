import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from '../context/AuthContext'
import * as authService from '../services/authService'
import { readSession, setActiveToken } from '../services/api'

vi.mock('../services/authService', () => ({ login: vi.fn(), signup: vi.fn() }))
vi.mock('../services/api', () => ({ readSession: vi.fn(), saveSession: vi.fn(), setActiveToken: vi.fn() }))

function Harness() {
  const { user, token, expired, login, signup, logout } = useAuth()
  return <><output data-testid="identity">{user?.name || 'guest'}:{token || 'none'}:{String(expired)}</output>
    <button onClick={() => login({ email: 'fan@example.test', password: 'secret' })}>Log in</button>
    <button onClick={() => signup({ name: 'Fan' })}>Sign up</button>
    <button onClick={logout}>Log out</button></>
}

beforeEach(() => {
  vi.mocked(readSession).mockReset().mockReturnValue(null)
  vi.mocked(authService.login).mockReset()
  vi.mocked(authService.signup).mockReset()
  vi.mocked(setActiveToken).mockReset()
})

describe('AuthProvider', () => {
  it('expires a restored session even when the user stays on a public page', async () => {
    const token = 'header.' + btoa(JSON.stringify({ exp: 1 })) + '.signature'
    vi.mocked(readSession).mockReturnValue({ token, user: { name: 'Fan' } })
    render(<AuthProvider><Harness /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('identity')).toHaveTextContent('guest:none:true'))
    expect(setActiveToken).toHaveBeenCalledWith(null)
  })
  it('hydrates an existing session, then clears it on logout', async () => {
    vi.mocked(readSession).mockReturnValue({ token: 'stored', user: { name: 'Old fan' } })
    render(<AuthProvider><Harness /></AuthProvider>)
    expect(screen.getByTestId('identity')).toHaveTextContent('Old fan:stored:false')
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(screen.getByTestId('identity')).toHaveTextContent('guest:none:false')
    expect(setActiveToken).toHaveBeenCalledWith(null)
  })
  it.each([['login', 'Log in'], ['signup', 'Sign up']])('persists a successful %s', async (action, label) => {
    vi.mocked(authService[action]).mockResolvedValue({ token: 'new-token', user: { name: 'Fan', role: 'fan' } })
    render(<AuthProvider><Harness /></AuthProvider>)
    await userEvent.click(screen.getByRole('button', { name: label }))
    await waitFor(() => expect(screen.getByTestId('identity')).toHaveTextContent('Fan:new-token:false'))
    expect(authService[action]).toHaveBeenCalledTimes(1)
    expect(setActiveToken).toHaveBeenCalledWith('new-token')
  })
  it('marks session expiry and allows a later login to reset the notice', async () => {
    vi.mocked(authService.login).mockResolvedValue({ token: 'new', user: { name: 'Fan' } })
    render(<AuthProvider><Harness /></AuthProvider>)
    act(() => window.dispatchEvent(new Event('krikbuzz:session-expired')))
    expect(screen.getByTestId('identity')).toHaveTextContent('guest:none:true')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
    await waitFor(() => expect(screen.getByTestId('identity')).toHaveTextContent('Fan:new:false'))
  })
  it('rejects useAuth outside its provider', () => {
    expect(() => render(<Harness />)).toThrow('useAuth must be used within AuthProvider')
  })
})
