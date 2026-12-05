export function WeekBar({ week, onPrev, onToday, onNext }: {
  week: string[]
  onPrev: () => void
  onToday: () => void
  onNext: () => void
}) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <div className="inline-flex divide-x divide-line overflow-hidden rounded-ctl border border-line-strong bg-surface shadow-card">
        <button
          className="px-2 py-1 text-xs text-ink-soft transition-colors hover:bg-sunken hover:text-ink"
          onClick={onPrev}
          aria-label="이전 주"
        >◀</button>
        <button
          className="px-2.5 py-1 text-xs font-medium transition-colors hover:bg-sunken"
          onClick={onToday}
        >이번 주</button>
        <button
          className="px-2 py-1 text-xs text-ink-soft transition-colors hover:bg-sunken hover:text-ink"
          onClick={onNext}
          aria-label="다음 주"
        >▶</button>
      </div>
      <span className="font-semibold tracking-tight">{week[0]} ~ {week[4]}</span>
    </div>
  )
}
