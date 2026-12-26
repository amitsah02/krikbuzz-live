import { act, renderHook, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import useMatchSocket, { mergeBalls } from '../hooks/useMatchSocket'
import { getBalls, getChat, getLeaderboard, listMatches } from '../services/matchService'

vi.mock('../services/matchService', () => ({
  getBalls: vi.fn(), getChat: vi.fn(), getLeaderboard: vi.fn(), listMatches: vi.fn(),
}))

const match = (matchId = 'fixture', lastSeq = 2) => ({ matchId, lastSeq, scoreboard: { totalRuns: 2, wickets: 0 } })
const ball = (seq, extra = {}) => ({ type: 'ball', matchId: 'fixture', seq, totalRuns: seq, scoreboard: { totalRuns: seq, wickets: 0 }, commentaryStatus: 'pending', ...extra })

class MockSocket {
  static instances = []
  constructor(url) { this.url = url; this.close = vi.fn(() => this.onclose?.()); MockSocket.instances.push(this) }
  open() { this.onopen?.() }
  message(frame) { this.onmessage?.({ data: JSON.stringify(frame) }) }
}

beforeEach(() => {
  MockSocket.instances = []
  vi.stubGlobal('WebSocket', MockSocket)
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  vi.mocked(listMatches).mockReset().mockResolvedValue([match()])
  vi.mocked(getBalls).mockReset().mockResolvedValue([])
  vi.mocked(getChat).mockReset().mockResolvedValue([])
  vi.mocked(getLeaderboard).mockReset().mockResolvedValue([])
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('mergeBalls', () => {
  it('sorts by descending sequence, deduplicates and retains completed commentary against a stale pending snapshot', () => {
    const rows = mergeBalls([ball(2, { commentary: 'Ready', commentaryStatus: 'generated' }), ball(1)], [ball(3), ball(2, { totalRuns: 4 })])
    expect(rows.map(item => item.seq)).toEqual([3, 2, 1])
    expect(rows[1]).toMatchObject({ totalRuns: 4, commentary: 'Ready', commentaryStatus: 'generated' })
  })
  it('caps the feed independently of the replay cursor', () => {
    expect(mergeBalls([], Array.from({ length: 100 }, (_, index) => ball(index + 1))).map(item => item.seq)).toEqual(Array.from({ length: 80 }, (_, index) => 100 - index))
  })
})

describe('useMatchSocket', () => {
  it('keeps commentary received before history and preserves fields on a stale fallback', async () => {
    const history = Promise.withResolvers()
    vi.mocked(getBalls).mockReturnValueOnce(history.promise)
    const { result } = renderHook(() => useMatchSocket('fixture'), { wrapper: StrictMode })
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))
    expect(listMatches).toHaveBeenCalledTimes(1)
    const socket = MockSocket.instances[0]
    await act(async () => {
      socket.message({ matchId: 'fixture', type: 'commentary', seq: 2, source: 'ai', commentary: 'Two!' })
      history.resolve([ball(2)])
    })
    await act(async () => socket.message({ matchId: 'fixture', type: 'commentary', seq: 2, source: 'fallback', commentary: 'Fallback' }))
    expect(result.current.balls[0]).toMatchObject({ commentary: 'Two!', commentaryStatus: 'generated', totalRuns: 2 })
  })

  it('restores other panels independently and reconnects even if the old socket is closing', async () => {
    const { result } = renderHook(() => useMatchSocket('fixture'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    const old = MockSocket.instances[0]
    old.close.mockImplementation(() => {})
    vi.mocked(getChat).mockRejectedValueOnce(new Error('network unavailable'))
    vi.mocked(getLeaderboard).mockResolvedValue([{ name: 'Updated' }])
    await act(async () => old.open())
    expect(result.current.leaderboard[0].name).toBe('Updated')
    expect(result.current.error).toBeTruthy()
    await act(async () => {
      window.dispatchEvent(new Event('offline'))
      window.dispatchEvent(new Event('online'))
    })
    expect(MockSocket.instances).toHaveLength(2)
    await act(async () => {
      old.message(ball(3, { totalRuns: 99 }))
      MockSocket.instances[1].open()
    })
    expect(result.current.error).toBe('')
    expect(result.current.balls).toEqual([])
  })
  it('subscribes after the REST checkpoint and merges replay with history without losing newer WS updates', async () => {
    let resolveHistory
    vi.mocked(getBalls).mockImplementationOnce(() => new Promise(resolve => { resolveHistory = resolve }))
    const { result } = renderHook(() => useMatchSocket('fixture'))
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))
    expect(MockSocket.instances[0].url).toContain('/ws?matchId=fixture&since=2')
    await act(async () => { MockSocket.instances[0].message(ball(3)); resolveHistory([ball(1), ball(2), ball(3, { commentaryStatus: 'generated', commentary: 'Fresh' })]) })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.balls.map(item => item.seq)).toEqual([3, 2, 1])
    expect(result.current.balls[0].commentary).toBe('Fresh')
    expect(result.current.match.lastSeq).toBe(3)
    await act(async () => MockSocket.instances[0].open())
    await waitFor(() => expect(result.current.connection).toBe('connected'))
    expect(getBalls).toHaveBeenCalledWith('fixture', 0)
  })

  it('closes on an out-of-order delivery, reconnects from the last contiguous sequence, and ignores duplicates', async () => {
    const { result } = renderHook(() => useMatchSocket('fixture'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    const first = MockSocket.instances[0]
    vi.useFakeTimers()
    await act(async () => first.message(ball(3)))
    await act(async () => first.message(ball(5)))
    expect(first.close).toHaveBeenCalledTimes(1)
    expect(result.current.balls.map(item => item.seq)).toEqual([3])
    expect(result.current.connection).toBe('reconnecting')
    await act(async () => { vi.advanceTimersByTime(1000) })
    expect(MockSocket.instances[1].url).toContain('since=3')
    await act(async () => { MockSocket.instances[1].message(ball(4)); MockSocket.instances[1].message(ball(5)); MockSocket.instances[1].message(ball(4, { commentary: 'Updated', commentaryStatus: 'generated' })) })
    expect(result.current.balls.map(item => item.seq)).toEqual([5, 4, 3])
    expect(result.current.balls[1].commentary).toBe('Updated')
  })

  it('applies chat, commentary and leaderboard frames only to the subscribed match', async () => {
    const { result } = renderHook(() => useMatchSocket('fixture'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    const socket = MockSocket.instances[0]
    await act(async () => {
      socket.message(ball(3))
      socket.message({ type: 'commentary', matchId: 'fixture', seq: 3, source: 'ai', commentary: 'Four!' })
      socket.message({ type: 'chat', matchId: 'fixture', message: { _id: 'a', text: 'Hi', createdAt: '2025-01-01T00:00:00Z' } })
      socket.message({ type: 'chat', matchId: 'other', message: { _id: 'b', text: 'Wrong match' } })
      socket.message({ type: 'leaderboard', matchId: 'fixture', leaderboard: [{ name: 'Fan', totalPoints: 3 }] })
      socket.message({ malformed: true })
    })
    expect(result.current.balls[0]).toMatchObject({ commentary: 'Four!', commentaryStatus: 'generated' })
    expect(result.current.messages.map(message => message.text)).toEqual(['Hi'])
    expect(result.current.leaderboard).toEqual([{ name: 'Fan', totalPoints: 3 }])
  })

  it('retries a failed initial load and closes the previous socket when the match changes', async () => {
    vi.mocked(listMatches).mockRejectedValueOnce(new Error('offline'))
    const { result, rerender, unmount } = renderHook(({ id }) => useMatchSocket(id), { initialProps: { id: 'fixture' } })
    await waitFor(() => expect(result.current.error).toBe('offline'))
    expect(MockSocket.instances).toHaveLength(0)
    act(() => result.current.retry())
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))
    vi.mocked(listMatches).mockResolvedValue([match('other', 7)])
    rerender({ id: 'other' })
    await waitFor(() => expect(MockSocket.instances).toHaveLength(2))
    expect(MockSocket.instances[0].close).toHaveBeenCalled()
    expect(MockSocket.instances[1].url).toContain('matchId=other&since=7')
    unmount()
    expect(MockSocket.instances[1].close).toHaveBeenCalled()
  })
})
