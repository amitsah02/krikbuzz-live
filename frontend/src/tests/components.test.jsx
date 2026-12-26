import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MatchCard from '../components/MatchCard'
import Scoreboard from '../components/Scoreboard'
import Commentary from '../components/Commentary'
import Leaderboard from '../components/Leaderboard'
import Predictions from '../components/Predictions'
import FanChat from '../components/FanChat'
import { useAuth } from '../context/AuthContext'
import { getPredictionEligibility, getPredictionHistory, submitPrediction, postChat } from '../services/matchService'

vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('../services/matchService', () => ({ getPredictionEligibility: vi.fn(), getPredictionHistory: vi.fn(), submitPrediction: vi.fn(), postChat: vi.fn() }))
const mount = element => render(<MemoryRouter>{element}</MemoryRouter>)
beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ user: null })
  vi.mocked(getPredictionEligibility).mockReset().mockResolvedValue({ open: true, target: { innings: 1, over: 3 } })
  vi.mocked(getPredictionHistory).mockReset().mockResolvedValue([])
  vi.mocked(submitPrediction).mockReset().mockResolvedValue({})
  vi.mocked(postChat).mockReset().mockResolvedValue({})
})

describe('match display components', () => {
  it('links to an encoded match and indicates its completed status', () => {
    mount(<MatchCard match={{ matchId: 'a/b', teams: [{ name: 'North Stars' }, { name: 'South' }], scoreboard: { status: 'completed', totalRuns: 120, wickets: 4 } }} />)
    expect(screen.getByRole('link')).toHaveAttribute('href', '/matches/a%2Fb')
    expect(screen.getByText('Completed')).toBeInTheDocument()
    expect(screen.getByText('North Stars')).toBeInTheDocument()
  })
  it('shows live connection, score, delivery and batter statistics', () => {
    mount(<Scoreboard match={{ matchId: 'one', teams: [{ name: 'North' }, { name: 'South' }], scoreboard: { totalRuns: 34, wickets: 1, striker: 'Ava', bowler: 'Bea', overs: '3.1' }, stats: { Ava: { runs: 22, ballsFaced: 15 }, Bea: { wickets: 1 } } }} connection="connected" balls={[{ over: 3, ballNumber: 1, totalRuns: 4 }]} />)
    expect(screen.getByText('Live · connected')).toBeInTheDocument()
    expect(screen.getByText('4 runs')).toBeInTheDocument()
    expect(screen.getByText('22 (15)')).toBeInTheDocument()
    expect(screen.getByText('1 wkts')).toBeInTheDocument()
  })
  it('renders commentary delivery markers and an empty state', () => {
    const { rerender } = mount(<Commentary />)
    expect(screen.getByText('The first ball is on its way')).toBeInTheDocument()
    rerender(<MemoryRouter><Commentary balls={[{ seq: 1, over: 0, ballNumber: 1, totalRuns: 4, bowler: 'Bea', batsman: 'Ava', commentary: 'Driven away', overComplete: true }]} /></MemoryRouter>)
    expect(screen.getByText('Driven away')).toBeInTheDocument()
    expect(screen.getByText(/Over complete/)).toBeInTheDocument()
  })
  it('renders leaderboard scores and its empty state', () => {
    const { rerender } = mount(<Leaderboard />)
    expect(screen.getByText('The field is wide open')).toBeInTheDocument()
    rerender(<MemoryRouter><Leaderboard leaderboard={[{ userId: 'one', name: 'Fan', correctPredictions: 2, totalPoints: 9 }]} /></MemoryRouter>)
    expect(screen.getByRole('cell', { name: 'Fan' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '9' })).toBeInTheDocument()
  })
})

describe('fan interactions', () => {
  it('does not transfer an unsubmitted selection to a different over', async () => {
    vi.mocked(useAuth).mockReturnValue({ user: { role: 'fan' } })
    const { rerender } = mount(<Predictions matchId="one" signal={0} />)
    await userEvent.click(await screen.findByRole('button', { name: /6–10 runs/i }))
    vi.mocked(getPredictionEligibility).mockResolvedValue({ open: true, target: { innings: 1, over: 4 } })
    rerender(<MemoryRouter><Predictions matchId="one" signal={1} /></MemoryRouter>)
    await screen.findByText(/Over 4/)
    expect(screen.getByRole('button', { name: /lock in prediction/i })).toBeDisabled()
  })
  it('prompts guests to log in rather than requesting prediction eligibility', () => {
    mount(<Predictions matchId="one" signal={0} />)
    expect(screen.getByRole('link', { name: /log in to predict/i })).toHaveAttribute('href', '/login')
    expect(getPredictionEligibility).not.toHaveBeenCalled()
  })
  it('submits the selected over prediction and reloads eligibility when signalled', async () => {
    vi.mocked(useAuth).mockReturnValue({ user: { role: 'fan' } })
    const { rerender } = mount(<Predictions matchId="one" signal={0} />)
    await screen.findByRole('button', { name: /6–10 runs/i })
    expect(screen.getByRole('button', { name: /lock in prediction/i })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: /6–10 runs/i }))
    await userEvent.click(screen.getByRole('button', { name: /lock in prediction/i }))
    await waitFor(() => expect(submitPrediction).toHaveBeenCalledWith('one', { innings: 1, over: 3, bucket: '6-10' }))
    await screen.findByRole('status')
    rerender(<MemoryRouter><Predictions matchId="one" signal={1} /></MemoryRouter>)
    await waitFor(() => expect(getPredictionEligibility).toHaveBeenCalledTimes(3))
  })
  it('renders chat messages and offers guests a login link', () => {
    mount(<FanChat matchId="one" messages={[{ _id: 'a', name: 'Fan', text: 'Great ball!' }]} />)
    expect(screen.getByRole('log', { name: 'Fan messages' })).toHaveTextContent('Great ball!')
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login')
  })
  it('lets fans send a trimmed chat message', async () => {
    vi.mocked(useAuth).mockReturnValue({ user: { role: 'fan' } })
    mount(<FanChat matchId="one" />)
    await userEvent.type(screen.getByRole('textbox', { name: 'Your message' }), '  Hello crowd  ')
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(postChat).toHaveBeenCalledWith('one', 'Hello crowd'))
    expect(screen.getByRole('textbox', { name: 'Your message' })).toHaveValue('')
  })
})
