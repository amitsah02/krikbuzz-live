import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Home from '../pages/Home'
import UpcomingMatchCard from '../components/match/UpcomingMatchCard'
import CompletedMatchCard from '../components/match/CompletedMatchCard'
import useMatchSocket from '../hooks/useMatchSocket'
import { listMatches } from '../services/matchService'
import { BALLS_PER_INNINGS, ballsBowled, completedMatches, fixtureDate, formatFixtureDate, matchResult, sampleTeams, upcomingMatches } from '../data/sampleMatches'

vi.mock('../hooks/useMatchSocket', () => ({ default: vi.fn() }))
vi.mock('../services/matchService', () => ({ listMatches: vi.fn() }))

const demo = { matchId: 'demo', teams: [{ name: 'Falcons' }, { name: 'Tigers' }], scoreboard: { status: 'live', innings: 2, battingTeam: 'Tigers', totalRuns: 56, wickets: 1, overs: '5.2', runRate: 10.5, target: 198 } }
const withRuns = totalRuns => ({ ...demo, scoreboard: { ...demo.scoreboard, totalRuns } })
const mount = (props = {}) => render(<MemoryRouter><Home {...props} /></MemoryRouter>)
const tab = name => screen.getByRole('tab', { name: new RegExp(`^${name}`) })
const liveCard = () => screen.findByRole('link', { name: /live demo/i })
const fixtures = () => screen.queryAllByRole('article', { name: /sample fixture$/ })
const results = () => screen.queryAllByRole('article', { name: /sample result$/ })

beforeEach(() => { vi.mocked(listMatches).mockReset().mockResolvedValue([demo]) })
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('homepage match list', () => {
  it('puts the live demo match first with its real score, then labelled sample fixtures and results', async () => {
    mount()
    const live = await liveCard()
    expect(live).toHaveAttribute('href', '/matches/demo')
    for (const text of ['Falcons vs Tigers', 'Tigers batting · Innings 2', '56/1', '5.2 overs', 'Run rate 10.50', 'Target 198', 'View match center']) expect(live).toHaveTextContent(text)
    const panel = screen.getByRole('tabpanel')
    expect(within(panel).getAllByRole('heading', { level: 2 }).map(heading => heading.textContent)).toEqual(['Live now', 'Upcoming', 'Results'])
    expect(screen.getByText('Sample fixtures')).toBeInTheDocument()
    expect(screen.getByText('Sample results')).toBeInTheDocument()
    expect(fixtures()).toHaveLength(6)
    expect(results()).toHaveLength(4)
    expect(tab('All Matches')).toHaveAttribute('aria-selected', 'true')
    expect(tab('All Matches')).toHaveTextContent('11')
  })

  it('shows only the matching matches for each filter tab', async () => {
    mount()
    await liveCard()
    const panel = screen.getByRole('tabpanel')

    await userEvent.click(tab('Live'))
    expect(tab('Live')).toHaveAttribute('aria-selected', 'true')
    expect(panel).toHaveAttribute('aria-labelledby', tab('Live').id)
    expect(within(panel).getAllByRole('link')).toHaveLength(1)
    expect([fixtures().length, results().length]).toEqual([0, 0])

    await userEvent.click(tab('Upcoming'))
    expect([within(panel).queryAllByRole('link').length, fixtures().length, results().length]).toEqual([0, 6, 0])
    expect(screen.getByText('Sample fixtures')).toBeInTheDocument()

    await userEvent.click(tab('Results'))
    expect([within(panel).queryAllByRole('link').length, fixtures().length, results().length]).toEqual([0, 0, 4])
    expect(screen.getByText('Sample results')).toBeInTheDocument()

    await userEvent.click(tab('All Matches'))
    expect([within(panel).getAllByRole('link').length, fixtures().length, results().length]).toEqual([1, 6, 4])
  })

  it('moves between the filter tabs with the arrow, Home and End keys', async () => {
    mount()
    await liveCard()
    tab('All Matches').focus()
    for (const [key, name] of [['{ArrowRight}', 'Live'], ['{End}', 'Results'], ['{ArrowRight}', 'All Matches'], ['{ArrowLeft}', 'Results'], ['{Home}', 'All Matches']]) {
      await userEvent.keyboard(key)
      expect(tab(name)).toHaveFocus()
      expect(tab(name)).toHaveAttribute('aria-selected', 'true')
    }
    expect(screen.getAllByRole('tab').map(item => item.tabIndex)).toEqual([0, -1, -1, -1])
  })

  it('only lets the backend match be opened, and opens no WebSocket', async () => {
    const WebSocketSpy = vi.fn()
    vi.stubGlobal('WebSocket', WebSocketSpy)
    mount()
    await liveCard()
    const panel = screen.getByRole('tabpanel')
    expect(within(panel).getAllByRole('link')).toHaveLength(1)
    expect(within(panel).queryAllByRole('button')).toHaveLength(0)
    expect(listMatches).toHaveBeenCalledTimes(1)
    expect(useMatchSocket).not.toHaveBeenCalled()
    expect(WebSocketSpy).not.toHaveBeenCalled()
  })

  it('keeps sample matches apart from backend match ids', async () => {
    const ids = [...upcomingMatches, ...completedMatches].map(match => match.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('sample-'))).toBe(true)
    // Even if a backend match had the same id as a sample, the two stay apart:
    // the backend match is the only link, and the sample with that id is still not one.
    vi.mocked(listMatches).mockResolvedValue([{ ...demo, matchId: ids[0] }])
    mount()
    expect(await liveCard()).toHaveAttribute('href', `/matches/${ids[0]}`)
    const panel = screen.getByRole('tabpanel')
    await userEvent.click(tab('Upcoming'))
    expect([within(panel).queryAllByRole('link').length, fixtures().length]).toEqual([0, 6])
    await userEvent.click(tab('Live'))
    expect([within(panel).getAllByRole('link').length, fixtures().length]).toEqual([1, 0])
  })

  it('still shows the sample matches when the backend cannot be reached', async () => {
    vi.mocked(listMatches).mockRejectedValue({ response: { status: 503, data: { error: 'Unavailable' } } })
    mount()
    expect(await screen.findByRole('alert')).toHaveTextContent('Unavailable')
    expect([fixtures().length, results().length]).toEqual([6, 4])
    expect(tab('Live')).toHaveTextContent('0')
  })
})

describe('live score on the homepage', () => {
  it('refreshes the score in the background from the match list', async () => {
    // The second answer waits until the test has seen the first score.
    let answerRefresh
    vi.mocked(listMatches).mockResolvedValueOnce([demo]).mockImplementation(() => new Promise(resolve => { answerRefresh = () => resolve([withRuns(60)]) }))
    mount({ refreshMs: 30 })
    const card = await liveCard()
    expect(card).toHaveTextContent('56/1')
    await waitFor(() => expect(answerRefresh).toBeTypeOf('function'))
    answerRefresh()
    await waitFor(() => expect(card).toHaveTextContent('60/1'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(useMatchSocket).not.toHaveBeenCalled()
  })

  it('keeps the last score and shows no error when a background refresh fails', async () => {
    vi.mocked(listMatches).mockResolvedValueOnce([demo]).mockRejectedValue({ response: { status: 503, data: { error: 'Unavailable' } } })
    mount({ refreshMs: 30 })
    await liveCard()
    await waitFor(() => expect(vi.mocked(listMatches).mock.calls.length).toBeGreaterThan(2))
    expect(screen.getByRole('link', { name: /live demo/i })).toHaveTextContent('56/1')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('recovers by itself when the backend comes back', async () => {
    vi.mocked(listMatches).mockRejectedValueOnce({ response: { status: 503, data: { error: 'Unavailable' } } }).mockResolvedValue([demo])
    mount({ refreshMs: 30 })
    expect(await liveCard()).toHaveTextContent('56/1')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('reports a failed manual refresh on every tab and keeps the last score on the page', async () => {
    mount()
    await liveCard()
    vi.mocked(listMatches).mockRejectedValue({ response: { status: 503, data: { error: 'Unavailable' } } })
    await userEvent.click(tab('Upcoming'))
    await userEvent.click(screen.getByRole('button', { name: 'Refresh matches' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Unavailable')
    expect(fixtures()).toHaveLength(6)
    await userEvent.click(tab('All Matches'))
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('link', { name: /live demo/i })).toHaveTextContent('56/1')
    expect(screen.queryByText('No matches right now')).not.toBeInTheDocument()
  })

  it('ignores an older answer that arrives after a newer one', async () => {
    // The background request is slow. A manual refresh starts later, answers first and must stay on the page.
    let answerSlowRequest
    vi.mocked(listMatches).mockResolvedValueOnce([demo])
      .mockImplementationOnce(() => new Promise(resolve => { answerSlowRequest = () => resolve([withRuns(57)]) }))
      .mockResolvedValueOnce([withRuns(60)])
      .mockImplementation(() => new Promise(() => {}))
    mount({ refreshMs: 30 })
    const card = await liveCard()
    await waitFor(() => expect(answerSlowRequest).toBeTypeOf('function'))
    await userEvent.click(screen.getByRole('button', { name: 'Refresh matches' }))
    await waitFor(() => expect(card).toHaveTextContent('60/1'))
    answerSlowRequest()
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(card).toHaveTextContent('60/1')
  })

  it('does not refresh while the browser tab is hidden', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    mount({ refreshMs: 20 })
    await liveCard()
    await new Promise(resolve => setTimeout(resolve, 150))
    expect(listMatches).toHaveBeenCalledTimes(1)
  })
})

describe('sample match data', () => {
  it('shows a fixture with its teams, format, series, date, India time and venue', () => {
    render(<UpcomingMatchCard match={upcomingMatches[0]} today={new Date('2026-12-25T10:00:00Z')} />)
    const card = screen.getByRole('article', { name: 'India vs Australia, sample fixture' })
    for (const text of ['T20', 'Sample fixture', 'Upcoming', 'Krikbuzz Demo T20 Cup · Match 1', 'India', 'Australia', 'Sat, 26 Dec · 7:00 PM IST', 'Wankhede Stadium, Mumbai']) expect(card).toHaveTextContent(text)
    expect(card.querySelector('time')).toHaveAttribute('datetime', '2026-12-26')
  })

  it('shows a result with both scores, overs, format, the Completed badge and the result line', () => {
    render(<CompletedMatchCard match={completedMatches[2]} />)
    const card = screen.getByRole('article', { name: 'West Indies vs South Africa, sample result' })
    for (const text of ['T20', 'Sample result', 'Completed', 'Krikbuzz Demo T20 Cup · Warm-up 2', 'West Indies', '149', '19.3 ov', 'South Africa', '150/4', '17.5 ov', 'South Africa won by 6 wickets (13 balls left)']) expect(card).toHaveTextContent(text)
    // A side that was all out shows its runs only.
    expect(card).not.toHaveTextContent('149/10')
  })

  it('counts fixture dates from today in India, so they are never in the past and do not change during the day', () => {
    expect(upcomingMatches.every(match => Number.isInteger(match.daysFromToday) && match.daysFromToday >= 1)).toBe(true)
    // Morning and late evening of 25 December in India give the same date.
    expect(fixtureDate(1, new Date('2026-12-25T01:00:00Z'))).toEqual(fixtureDate(1, new Date('2026-12-25T18:00:00Z')))
    // 20:00 UTC on 25 December is already 26 December in India.
    expect(formatFixtureDate(fixtureDate(1, new Date('2026-12-25T20:00:00Z')))).toBe('Sun, 27 Dec')
    // Dates roll over the end of the month and year.
    expect(formatFixtureDate(fixtureDate(9, new Date('2026-12-25T10:00:00Z')))).toBe('Sun, 3 Jan')
  })

  it('gives every result line that follows from the two scores', () => {
    expect(completedMatches.map(match => matchResult(match).text)).toEqual([
      'England won by 15 runs',                          // 176 - 161
      'New Zealand won by 5 wickets (10 balls left)',    // 10 - 5 wickets, 300 - 290 balls
      'South Africa won by 6 wickets (13 balls left)',   // 10 - 4 wickets, 120 - 107 balls
      'Afghanistan won by 24 runs',                      // 243 - 219
    ])
    expect(completedMatches.map(match => matchResult(match).winner)).toEqual(['ENG', 'NZ', 'SA', 'AFG'])
    const close = (first, second) => matchResult({ format: 'T20', innings: [{ team: 'IND', overs: '20', wickets: 5, ...first }, { team: 'AUS', ...second }] })
    expect(close({ runs: 150 }, { runs: 149, wickets: 8, overs: '20' }).text).toBe('India won by 1 run')
    expect(close({ runs: 150 }, { runs: 151, wickets: 9, overs: '19.5' }).text).toBe('Australia won by 1 wicket (1 ball left)')
    expect(close({ runs: 150 }, { runs: 150, wickets: 8, overs: '20' })).toEqual({ winner: null, text: 'Match tied' })
  })

  it('uses scores that a real scorecard could show', () => {
    for (const match of completedMatches) {
      const [first, second] = match.innings
      const limit = BALLS_PER_INNINGS[match.format]
      for (const innings of match.innings) {
        expect(innings.wickets >= 0 && innings.wickets <= 10).toBe(true)
        expect(Number(innings.overs.split('.')[1] ?? 0)).toBeLessThan(6)
        expect(ballsBowled(innings.overs)).toBeLessThanOrEqual(limit)
        // An innings stops early only when the side is all out or has won.
        const won = innings === second && second.runs > first.runs
        expect(innings.wickets === 10 || ballsBowled(innings.overs) === limit || won).toBe(true)
      }
      // A chase ends on the winning hit, so it passes the target by six at most and is not all out.
      if (second.runs > first.runs) expect(second.runs - first.runs <= 6 && second.wickets < 10).toBe(true)
    }
  })

  it('gives every team badge readable contrast', () => {
    const luminance = hex => {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    for (const team of Object.values(sampleTeams)) {
      const [dark, light] = [luminance(team.color), luminance(team.tint)].sort((a, b) => a - b)
      expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5)
    }
    const used = [...upcomingMatches.flatMap(match => match.teams), ...completedMatches.flatMap(match => match.innings.map(innings => innings.team))]
    expect(used.every(code => sampleTeams[code])).toBe(true)
  })
})
