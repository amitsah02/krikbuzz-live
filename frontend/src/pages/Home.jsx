import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import MatchCard from '../components/MatchCard.jsx'
import Icon from '../components/Icon.jsx'
import MatchFilters from '../components/match/MatchFilters.jsx'
import FeaturedMatchCard from '../components/match/FeaturedMatchCard.jsx'
import UpcomingMatchCard from '../components/match/UpcomingMatchCard.jsx'
import CompletedMatchCard from '../components/match/CompletedMatchCard.jsx'
import { completedMatches, upcomingMatches } from '../data/sampleMatches.js'
import { listMatches } from '../services/matchService.js'
import { errorMessage } from '../services/api.js'

// One block of the list: a heading, how many matches it holds and, for sample data, a clear label.
function Section({ title, count, live = false, label, note, children }) {
  return (
    <section>
      <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex items-center gap-2">
          {live && <span className="live-dot text-green-600" />}
          <h2 className="display-font mb-0 text-lg font-bold">{title}</h2>
          <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-500">{count}</span>
        </div>
        {label && <span className="rounded-md border border-dashed border-slate-400 px-2 py-1 text-[10px] font-extrabold uppercase tracking-widest text-slate-600">{label}</span>}
        {note && <p className="mb-0 text-xs text-slate-500">{note}</p>}
      </div>
      {children}
    </section>
  )
}

export default function Home({ refreshMs = 5000 }) {
  const [matches, setMatches] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  // Fixture dates are counted from the day the page was opened, so they do not change while it stays open.
  const [today] = useState(() => new Date())
  const inFlight = useRef(0)   // requests that have not answered yet
  const newest = useRef(0)     // number of the request that was started last
  const { hash } = useLocation()

  // "quiet" is the background refresh: it never shows the loading state or an error message.
  const load = useCallback(async ({ quiet = false } = {}) => {
    if (quiet && inFlight.current > 0) return
    const request = ++newest.current
    inFlight.current += 1
    if (!quiet) { setLoading(true); setError('') }
    try {
      const list = await listMatches() || []
      // An older request may answer after a newer one. Only the newest may update the page.
      if (request === newest.current) { setMatches(list); setError('') }
    } catch (err) {
      // A failed background refresh keeps the last scores on the page.
      if (!quiet && request === newest.current) setError(errorMessage(err))
    } finally {
      inFlight.current -= 1
      if (!quiet && request === newest.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active) load() })
    return () => { active = false }
  }, [load])

  // Keep the live score fresh over the normal match list request. The homepage opens no WebSocket:
  // the backend counts every open socket as a viewer of the match.
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) load({ quiet: true }) }, refreshMs)
    return () => clearInterval(timer)
  }, [load, refreshMs])

  useEffect(() => { if (hash === '#matches') document.getElementById('matches')?.scrollIntoView({ behavior: 'smooth' }) }, [hash, loading])

  const [featured, ...otherMatches] = matches
  const counts = {
    all: matches.length + upcomingMatches.length + completedMatches.length,
    live: matches.length,
    upcoming: upcomingMatches.length,
    results: completedMatches.length,
  }
  const show = section => filter === 'all' || filter === section
  const errorBox = error && (
    <div className="notice-error mb-5 flex flex-wrap items-center justify-between gap-3" role="alert">
      <span>{error}</span>
      <button type="button" onClick={() => load()} className="font-bold underline">Try again</button>
    </div>
  )

  return (
    <div className="mx-auto max-w-[1240px] px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-2 text-green-600">Live cricket</p>
          <h1 className="display-font mb-2 text-3xl font-bold tracking-tight sm:text-4xl">Match center</h1>
          <p className="mb-0 text-sm text-slate-500">Scores, ball-by-ball commentary, predictions, and fan chat.</p>
        </div>
        <button type="button" onClick={() => load()} disabled={loading} className="action-secondary !py-2.5">
          <Icon name="refresh" size={15} /> Refresh matches
        </button>
      </div>

      <div id="matches" className="scroll-mt-24">
        <MatchFilters value={filter} onChange={setFilter} counts={counts} />

        {/* The live section shows its own error. On the other tabs the message goes here instead. */}
        {!show('live') && error && <div className="mt-7">{errorBox}</div>}

        <div id="matches-panel" role="tabpanel" aria-labelledby={`filter-${filter}`} tabIndex={0} className="mt-7 space-y-10">
          {show('live') && (
            <Section title="Live now" count={matches.length} live note={`Real scores from the backend, refreshed every ${Math.round(refreshMs / 1000)} seconds.`}>
              {errorBox}
              {loading && !matches.length ? (
                <div className="skeleton h-60 !rounded-[24px]" />
              ) : featured ? (
                <div className="space-y-5">
                  <FeaturedMatchCard match={featured} />
                  {otherMatches.length > 0 && (
                    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                      {otherMatches.map(match => <MatchCard key={match.matchId} match={match} />)}
                    </div>
                  )}
                </div>
              ) : !error && (
                <div className="surface px-5 py-14 text-center">
                  <Icon name="ball" className="mx-auto mb-3 text-slate-300" size={30} />
                  <p className="mb-0 font-bold">No matches right now</p>
                  <p className="mb-0 mt-1 text-sm text-slate-500">Check back soon for live coverage.</p>
                </div>
              )}
            </Section>
          )}

          {show('upcoming') && (
            <Section title="Upcoming" count={upcomingMatches.length} label="Sample fixtures" note="Illustrative demo fixtures, not a real schedule.">
              <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                {upcomingMatches.map(match => <UpcomingMatchCard key={match.id} match={match} today={today} />)}
              </div>
            </Section>
          )}

          {show('results') && (
            <Section title="Results" count={completedMatches.length} label="Sample results" note="Illustrative demo results, not real scores.">
              <div className="grid gap-5 md:grid-cols-2">
                {completedMatches.map(match => <CompletedMatchCard key={match.id} match={match} />)}
              </div>
            </Section>
          )}
        </div>
      </div>
    </div>
  )
}
