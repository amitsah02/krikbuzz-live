import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Auth from '../pages/Auth'
import Home from '../pages/Home'
import MatchCenter from '../pages/MatchCenter'
import AskMatch from '../components/AskMatch'
import useMatchSocket from '../hooks/useMatchSocket'
import { useAuth } from '../context/AuthContext'
import { askMatch, listMatches, simulate } from '../services/matchService'

vi.mock('../hooks/useMatchSocket', () => ({ default: vi.fn() }))
vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('../services/matchService', () => ({ listMatches: vi.fn(), simulate: vi.fn(), getPredictionEligibility: vi.fn(), getPredictionHistory: vi.fn(), askMatch: vi.fn() }))
const mount = (element, route = '/') => render(<MemoryRouter initialEntries={[route]}><Routes><Route path="/" element={element} /><Route path="/matches/:matchId" element={element} /><Route path="/login" element={element} /><Route path="/signup" element={element} /></Routes></MemoryRouter>)
const socketState = { match: { matchId: 'one', teams: [{ name: 'North' }, { name: 'South' }], scoreboard: { totalRuns: 3, wickets: 0 } }, balls: [], leaderboard: [], messages: [], connection: 'connected', loading: false, error: '', retry: vi.fn(), refreshPredictionsSignal: 0 }
beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ user: null, login: vi.fn().mockResolvedValue({}), signup: vi.fn().mockResolvedValue({}) })
  vi.mocked(listMatches).mockReset().mockResolvedValue([])
  vi.mocked(simulate).mockReset().mockResolvedValue({})
  vi.mocked(askMatch).mockReset().mockResolvedValue('The batting side is ahead.')
  vi.mocked(useMatchSocket).mockReturnValue(socketState)
})

describe('authentication forms', () => {
  it('trims login email and submits the entered password', async () => {
    const login = vi.fn().mockResolvedValue({})
    vi.mocked(useAuth).mockReturnValue({ user: null, login, signup: vi.fn() })
    mount(<Auth />, '/login')
    await userEvent.type(screen.getByLabelText('Email address'), '  fan@example.test  ')
    await userEvent.type(screen.getByLabelText('Password'), 'password123')
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }))
    await waitFor(() => expect(login).toHaveBeenCalledWith({ email: 'fan@example.test', password: 'password123' }))
  })
  it('trims signup name and displays server errors', async () => {
    const signup = vi.fn().mockRejectedValue({ response: { status: 400, data: { error: 'Email already used' } } })
    vi.mocked(useAuth).mockReturnValue({ user: null, login: vi.fn(), signup })
    mount(<Auth mode="signup" />, '/signup')
    await userEvent.type(screen.getByLabelText('Your name'), '  Fan  ')
    await userEvent.type(screen.getByLabelText('Email address'), 'fan@example.test')
    await userEvent.type(screen.getByLabelText('Password'), 'password123')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    await waitFor(() => expect(signup).toHaveBeenCalledWith({ name: 'Fan', email: 'fan@example.test', password: 'password123' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Email already used')
  })
})

describe('match questions', () => {
  it('sends a trimmed question and displays the answer', async () => {
    mount(<AskMatch matchId="one" />)
    await userEvent.type(screen.getByRole('textbox', { name: 'Your match question' }), '  How is it going?  ')
    await userEvent.click(screen.getByRole('button', { name: 'Ask question' }))
    await waitFor(() => expect(askMatch).toHaveBeenCalledWith('one', 'How is it going?'))
    expect(await screen.findByRole('status')).toHaveTextContent('The batting side is ahead.')
  })
})

describe('match pages', () => {
  it('shows matches from the service and refreshes the list', async () => {
    vi.mocked(listMatches).mockResolvedValue([{ matchId: 'one', teams: [{ name: 'North' }, { name: 'South' }], scoreboard: { totalRuns: 1, wickets: 0 } }])
    mount(<Home />)
    expect(await screen.findByRole('link', { name: /match one/i })).toHaveAttribute('href', '/matches/one')
    await userEvent.click(screen.getByRole('button', { name: 'Refresh matches' }))
    await waitFor(() => expect(listMatches).toHaveBeenCalledTimes(2))
  })
  it('offers retry after a failed match-list request', async () => {
    vi.mocked(listMatches).mockRejectedValueOnce({ response: { status: 503, data: { error: 'Unavailable' } } }).mockResolvedValue([])
    mount(<Home />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Unavailable')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No matches right now')).toBeInTheDocument()
  })
  it('displays match-unavailable retry and switches live tabs', async () => {
    vi.mocked(useMatchSocket).mockReturnValueOnce({ ...socketState, match: null, error: 'Not found' })
    const { unmount } = mount(<MatchCenter />, '/matches/one')
    expect(screen.getByText('Match unavailable')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(socketState.retry).toHaveBeenCalled()
    unmount()
    mount(<MatchCenter />, '/matches/one')
    expect(useMatchSocket).toHaveBeenCalledWith('one')
    await userEvent.click(screen.getByRole('tab', { name: 'Fan chat' }))
    expect(screen.getByRole('tab', { name: 'Fan chat' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('log', { name: 'Fan messages' })).toBeInTheDocument()
  })
  it('limits simulation to admins and reports simulation errors', async () => {
    const { unmount } = mount(<MatchCenter />, '/matches/one')
    expect(screen.queryByRole('button', { name: 'Simulate a ball' })).not.toBeInTheDocument()
    unmount()
    vi.mocked(useAuth).mockReturnValue({ user: { role: 'admin' } })
    vi.mocked(simulate).mockRejectedValue({ response: { status: 403, data: { error: 'Forbidden' } } })
    mount(<MatchCenter />, '/matches/one')
    await userEvent.click(screen.getByRole('button', { name: 'Simulate a ball' }))
    await waitFor(() => expect(simulate).toHaveBeenCalledWith('one'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden')
  })
})
