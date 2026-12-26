import { Link } from 'react-router-dom'
import Icon from '../Icon.jsx'
import { TeamMark } from '../MatchCard.jsx'

// The real match at the top of the homepage. Every value shown here comes from the backend.
export default function FeaturedMatchCard({ match }) {
  const s = match.scoreboard || {}
  const names = (match.teams || []).map(team => team.name)
  const complete = s.status === 'matchComplete' || s.status === 'completed'
  const runRate = typeof s.runRate === 'number' && Number.isFinite(s.runRate) ? s.runRate.toFixed(2) : null

  return (
    <Link
      to={`/matches/${encodeURIComponent(match.matchId)}`}
      className="group relative block overflow-hidden rounded-[24px] bg-[#0F172A] text-white shadow-xl shadow-slate-900/10"
    >
      <div className="score-grid absolute inset-0 opacity-30" />
      <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <span className={`pill ${complete ? 'bg-white/10 text-slate-300' : 'bg-green-500/15 text-green-300'}`}>
              {!complete && <span className="live-dot" />}
              {complete ? 'Completed' : 'Live demo'}
            </span>
            <span className="eyebrow text-slate-400">Match {match.matchId}</span>
          </div>

          <h3 className="display-font mb-1 text-xl font-bold tracking-tight sm:text-2xl">{names.join(' vs ') || 'Demo match'}</h3>
          <p className="eyebrow mb-4 text-slate-400">
            {s.battingTeam ? `${s.battingTeam} batting` : 'Awaiting play'} · Innings {s.innings ?? '—'}
          </p>

          <div className="flex items-center gap-3">
            <TeamMark name={s.battingTeam || names[0]} dark />
            <p className="display-font mb-0 text-4xl font-bold tabular-nums tracking-tight sm:text-5xl">
              {s.totalRuns ?? '—'}<span className="text-slate-500">/</span>{s.wickets ?? '—'}
            </p>
          </div>

          <p className="mb-0 mt-3 text-sm font-medium text-slate-300">
            {s.overs ?? '0.0'} overs
            {runRate && <><span className="mx-2 text-slate-500">•</span>Run rate {runRate}</>}
            {s.target != null && <><span className="mx-2 text-slate-500">•</span>Target {s.target}</>}
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:items-start lg:items-end">
          <span className="action-primary w-full sm:w-auto">
            View match center <Icon name="arrow" size={15} className="transition-transform group-hover:translate-x-1" />
          </span>
          <p className="mb-0 text-xs text-slate-400">Commentary, predictions and fan chat</p>
        </div>
      </div>
    </Link>
  )
}
