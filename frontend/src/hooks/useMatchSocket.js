import { useCallback, useEffect, useRef, useState } from 'react'
import { getBalls, getChat, getLeaderboard, listMatches } from '../services/matchService'

const FEED_LIMIT = 80
const CHAT_LIMIT = 50
const wsBase = () => import.meta.env.DEV
  ? `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`
  : (import.meta.env.VITE_WS_URL || 'ws://localhost:5000').replace(/\/$/, '')
const mergeById = (previous, incoming) => {
  const rows = new Map(previous.map(item => [item._id, item]))
  for (const item of incoming) rows.set(item._id, item)
  return [...rows.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a._id.localeCompare(b._id)).slice(-CHAT_LIMIT)
}

// Ball sequence, not the size of the visible feed, controls replay.
export function mergeBalls(previous, incoming) {
  const rows = new Map(previous.map(item => [item.seq, item]))
  for (const ball of incoming) {
    const old = rows.get(ball.seq)
    if (old && (ball.commentaryStatus === 'pending' && old.commentaryStatus !== 'pending'
      || ball.commentaryStatus === 'fallback' && old.commentaryStatus === 'generated')) {
      rows.set(ball.seq, { ...old, ...ball, commentary: old.commentary, commentaryStatus: old.commentaryStatus })
    } else rows.set(ball.seq, { ...old, ...ball })
  }
  return [...rows.values()].sort((a, b) => b.seq - a.seq).slice(0, FEED_LIMIT)
}

export default function useMatchSocket(matchId) {
  const [match, setMatch] = useState(null)
  const [balls, setBalls] = useState([])
  const [leaderboard, setLeaderboard] = useState([])
  const [messages, setMessages] = useState([])
  const [connection, setConnection] = useState('connecting')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshPredictionsSignal, setRefreshPredictionsSignal] = useState(0)
  const [retryKey, setRetryKey] = useState(0)
  const retry = useCallback(() => setRetryKey(key => key + 1), [])
  const cursor = useRef(0)
  const matchRef = useRef(null)
  const ballsRef = useRef([])

  useEffect(() => {
    if (!matchId) return undefined
    let active = true
    let socket = null
    let timer = null
    let refreshTimer
    const earlyLines = new Map()
    let attempt = 0
    let started = false
    let leaderboardVersion = 0
    cursor.current = 0
    matchRef.current = null
    ballsRef.current = []
    // Deliberately reset when the selected match or retry key changes.
    queueMicrotask(() => { if (active) { setMatch(null); setBalls([]); setMessages([]); setLeaderboard([]); setLoading(true); setError(''); setConnection('connecting') } })

    function applyMatch(next) {
      if (!active || !next || (matchRef.current && next.lastSeq < matchRef.current.lastSeq) || next.lastSeq < cursor.current) return
      matchRef.current = next
      setMatch(next)
    }
    async function refreshMatch() {
      const list = await listMatches()
      const current = list.find(item => item.matchId === matchId)
      if (!current) throw new Error('Match not found')
      applyMatch(current)
    }
    function mergeHistory(rows) {
      // A commentary event can beat the initial REST history or the replayed ball.
      const updated = rows.map(row => {
        const line = earlyLines.get(row.seq)
        earlyLines.delete(row.seq)
        return line && row.commentaryStatus !== 'generated' ? { ...row, ...line } : row
      })
      ballsRef.current = mergeBalls(ballsRef.current, updated)
      setBalls(ballsRef.current)
    }
    function applyBall(ball) {
      if (!active || ball.matchId !== matchId) return
      if (ball.seq <= cursor.current) {
        // Duplicates can carry fresher commentary; they never advance the cursor.
        if (ballsRef.current.some(item => item.seq === ball.seq)) {
          mergeHistory([ball])
        }
        return
      }
      if (ball.seq !== cursor.current + 1) {
        // Let the server's ordered replay refill the gap from our last complete ball.
        socket?.close()
        return
      }
      cursor.current = ball.seq
      mergeHistory([ball])
      if (!ball.inningsComplete && !ball.matchComplete) {
        const old = matchRef.current
        if (old && ball.seq >= old.lastSeq) applyMatch({ ...old, lastSeq: ball.seq, scoreboard: ball.scoreboard })
      }
      // The ball snapshot is the *finished* innings/cycle at a boundary.
      // Only GET /api/matches can provide the new current scoreboard and stats.
      // Collapse a burst of replayed balls into one authoritative stats refresh.
      clearTimeout(refreshTimer)
      refreshTimer = setTimeout(() => refreshMatch().catch(() => {
        if (active) setError('Could not refresh player statistics.')
      }), 100)
      if (ball.ballNumber === 1 || ball.overComplete || ball.inningsComplete || ball.matchComplete) {
        setRefreshPredictionsSignal(value => value + 1)
      }
    }
    async function reconcile(ws) {
      const rankVersionAtStart = leaderboardVersion
      const earliest = ballsRef.current.at(-1)?.seq
      const since = earliest ? earliest - 1 : cursor.current
      const [history, chat, ranks] = await Promise.allSettled([
        getBalls(matchId, since), getChat(matchId), getLeaderboard(matchId),
      ])
      if (!active || socket !== ws) return
      // The REST read may race a later WS update. Merge rows, never replace them.
      if (history.status === 'fulfilled') {
        mergeHistory(history.value.filter(ball => ball.seq <= cursor.current))
        for (const ball of history.value.filter(ball => ball.seq > cursor.current)) applyBall(ball)
      }
      if (chat.status === 'fulfilled') setMessages(previous => mergeById(previous, chat.value))
      if (ranks.status === 'fulfilled' && rankVersionAtStart === leaderboardVersion) setLeaderboard(ranks.value)
      await refreshMatch()
      if (!active || socket !== ws) return
      setRefreshPredictionsSignal(value => value + 1)
      setError([history, chat, ranks].some(r => r.status === 'rejected') ? 'Some match details could not be refreshed. Try again.' : '')
    }
    function connect() {
      if (!active || !started || !navigator.onLine || socket) return
      setConnection(attempt ? 'reconnecting' : 'connecting')
      const ws = new WebSocket(`${wsBase()}/ws?matchId=${encodeURIComponent(matchId)}&since=${cursor.current}`)
      socket = ws
      ws.onopen = () => {
        if (!active || socket !== ws) return
        attempt = 0
        setConnection('connected')
        reconcile(ws).catch(() => { if (active && socket === ws) setError('Some match details could not be refreshed. Try again.') })
      }
      ws.onmessage = event => {
        if (!active || socket !== ws) return
        try {
          const frame = JSON.parse(event.data)
          if (frame.matchId !== matchId) return
          if (frame.type === 'ball') applyBall(frame)
          else if (frame.type === 'commentary') {
            const line = { commentary: frame.commentary, commentaryStatus: frame.source === 'ai' ? 'generated' : 'fallback' }
            if (ballsRef.current.some(ball => ball.seq === frame.seq)) {
              mergeHistory([{ seq: frame.seq, ...line }])
            } else {
              earlyLines.set(frame.seq, line)
              if (earlyLines.size > FEED_LIMIT) earlyLines.delete(earlyLines.keys().next().value)
            }
          } else if (frame.type === 'chat' && frame.message) setMessages(previous => mergeById(previous, [frame.message]))
          else if (frame.type === 'leaderboard') {
            leaderboardVersion++
            setLeaderboard(frame.leaderboard)
            setRefreshPredictionsSignal(value => value + 1)
          }
        } catch { /* An invalid frame should not corrupt processed state. */ }
      }
      ws.onclose = () => {
        if (!active || socket !== ws) return
        socket = null
        setConnection(navigator.onLine ? 'reconnecting' : 'disconnected')
        if (navigator.onLine) {
          clearTimeout(timer)
          timer = setTimeout(connect, Math.min(1000 * 2 ** attempt++, 16000))
        }
      }
      ws.onerror = () => { /* onclose handles retry */ }
    }
    function offline() {
      clearTimeout(timer)
      clearTimeout(refreshTimer)
      setConnection('disconnected')
      const previous = socket
      socket = null
      previous?.close()
    }
    function online() {
      clearTimeout(timer)
      if (!started) retry()
      else if (!socket) connect()
    }
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    async function initialize() {
      try {
        const list = await listMatches()
        if (!active) return
        const current = list.find(item => item.matchId === matchId)
        if (!current) throw new Error('Match not found')
        // REST checkpoint before socket subscription. Replay starts strictly after it.
        cursor.current = current.lastSeq
        applyMatch(current)
        started = true
        connect()
        const recent = await getBalls(matchId, Math.max(0, current.lastSeq - FEED_LIMIT))
        if (!active) return
        mergeHistory(recent.filter(ball => ball.seq <= cursor.current))
        for (const ball of recent.filter(ball => ball.seq > cursor.current)) applyBall(ball)
        setLoading(false)
      } catch (problem) {
        if (active) { setError(problem.message || 'Could not load the match'); setLoading(false); setConnection('disconnected') }
      }
    }
    queueMicrotask(() => { if (active) initialize() })
    return () => {
      active = false
      clearTimeout(timer)
      clearTimeout(refreshTimer)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
      if (socket) {
        socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null
        socket.close()
      }
      if (!started) cursor.current = 0
    }
  }, [matchId, retryKey, retry])

  return { match, balls, leaderboard, messages, connection, loading, error, retry, refreshPredictionsSignal }
}
