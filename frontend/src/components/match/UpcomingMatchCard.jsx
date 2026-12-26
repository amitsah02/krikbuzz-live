import Icon from '../Icon.jsx'
import { fixtureDate, formatFixtureDate, sampleTeams } from '../../data/sampleMatches.js'

// A team shown by its short code, for example IND. The full name is always printed next to it.
export function TeamBadge({ code }) {
  const team = sampleTeams[code]
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[11px] font-extrabold tracking-wide"
      style={{ backgroundColor: team.tint, color: team.color }}
    >
      {code}
    </span>
  )
}

// The top of every sample card: the match format, a "sample" marker and the status badge.
export function SampleCardHeader({ format, marker, status, statusClass, series, stage }) {
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <span className="whitespace-nowrap rounded-md border border-slate-200 px-2 py-0.5 text-[11px] font-extrabold text-slate-700">{format}</span>
        <span className={`pill whitespace-nowrap ${statusClass}`}>{status}</span>
      </div>
      <p className="eyebrow mb-1 text-slate-400">{marker}</p>
      <p className="mb-4 text-xs font-semibold text-slate-500">{series} · {stage}</p>
    </>
  )
}

// A sample fixture. It is not a link, because there is no match behind it to open.
export default function UpcomingMatchCard({ match, today }) {
  const date = fixtureDate(match.daysFromToday, today)

  return (
    <article className="surface flex h-full flex-col p-5" aria-label={`${match.teams.map(code => sampleTeams[code].name).join(' vs ')}, sample fixture`}>
      <SampleCardHeader format={match.format} marker="Sample fixture" status="Upcoming" statusClass="bg-amber-50 text-amber-800" series={match.series} stage={match.stage} />

      <div className="space-y-3">
        {match.teams.map(code => (
          <div key={code} className="flex items-center gap-3">
            <TeamBadge code={code} />
            <span className="truncate text-sm font-bold text-slate-800 sm:text-base">{sampleTeams[code].name}</span>
          </div>
        ))}
      </div>

      <div className="mt-auto space-y-2 pt-5 text-xs text-slate-500">
        <p className="mb-0 flex items-center gap-2 border-t border-slate-100 pt-4 font-semibold text-slate-700">
          <Icon name="calendar" size={15} className="shrink-0 text-slate-400" />
          <span><time dateTime={date.toISOString().slice(0, 10)}>{formatFixtureDate(date)}</time> · {match.time} IST</span>
        </p>
        <p className="mb-0 flex items-center gap-2">
          <Icon name="pin" size={15} className="shrink-0 text-slate-400" />
          <span>{match.venue}</span>
        </p>
      </div>
    </article>
  )
}
