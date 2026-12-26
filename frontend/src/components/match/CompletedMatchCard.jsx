import Icon from '../Icon.jsx'
import { SampleCardHeader, TeamBadge } from './UpcomingMatchCard.jsx'
import { matchResult, sampleTeams } from '../../data/sampleMatches.js'

// "149" for a side that was all out, otherwise runs and wickets such as "176/5".
const score = innings => (innings.wickets === 10 ? String(innings.runs) : `${innings.runs}/${innings.wickets}`)

// A sample result. Like a sample fixture it is not a link.
export default function CompletedMatchCard({ match }) {
  const result = matchResult(match)

  return (
    <article className="surface flex h-full flex-col p-5" aria-label={`${match.innings.map(innings => sampleTeams[innings.team].name).join(' vs ')}, sample result`}>
      <SampleCardHeader format={match.format} marker="Sample result" status="Completed" statusClass="bg-slate-100 text-slate-500" series={match.series} stage={match.stage} />

      <div className="space-y-3">
        {match.innings.map(innings => {
          const won = innings.team === result.winner
          return (
            <div key={innings.team} className="flex items-center gap-3">
              <TeamBadge code={innings.team} />
              <span className={`min-w-0 flex-1 truncate text-sm sm:text-base ${won ? 'font-bold text-slate-900' : 'font-semibold text-slate-500'}`}>
                {sampleTeams[innings.team].name}
              </span>
              <span className="text-right">
                <span className={`display-font block text-base tabular-nums ${won ? 'font-bold text-slate-900' : 'font-semibold text-slate-500'}`}>{score(innings)}</span>
                <span className="block text-[11px] font-semibold text-slate-400">{innings.overs} ov</span>
              </span>
            </div>
          )
        })}
      </div>

      <p className="mb-0 mt-auto pt-5">
        <span className="flex items-center gap-2 border-t border-slate-100 pt-4 text-xs font-bold text-green-600">
          <Icon name="trophy" size={15} className="shrink-0" />
          {result.text}
        </span>
      </p>
    </article>
  )
}
