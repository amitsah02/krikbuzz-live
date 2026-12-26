const filters = [
  { id: 'all', label: 'All Matches' },
  { id: 'live', label: 'Live' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'results', label: 'Results' },
]

// Filter tabs for the homepage. They follow the same keyboard rules as the tabs on the match page:
// the arrow keys, Home and End move between tabs.
export default function MatchFilters({ value, onChange, counts = {} }) {
  const onKeyDown = (event, index) => {
    const last = filters.length - 1
    const next = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key]
    if (next === undefined) return
    event.preventDefault()
    onChange(filters[next].id)
    event.currentTarget.parentElement.querySelectorAll('[role="tab"]')[next]?.focus()
  }

  return (
    <div role="tablist" aria-label="Filter matches" className="match-filters">
      {filters.map((filter, index) => {
        const selected = filter.id === value
        return (
          <button
            key={filter.id}
            type="button"
            role="tab"
            id={`filter-${filter.id}`}
            aria-selected={selected}
            aria-controls="matches-panel"
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(filter.id)}
            onKeyDown={event => onKeyDown(event, index)}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border font-bold transition-colors ${selected ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'}`}
          >
            {filter.label}
            <span className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${selected ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-500'}`}>
              {counts[filter.id] ?? 0}
            </span>
          </button>
        )
      })}
    </div>
  )
}
