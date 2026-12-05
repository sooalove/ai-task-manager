import type { PeriodScale } from '../usePeriod'

const SCALES: Array<[PeriodScale, string]> = [['day', '일'], ['week', '주'], ['month', '월']]

export function PeriodBar({ scale, onScale, label, onPrev, onToday, onNext }: {
  scale: PeriodScale
  onScale: (s: PeriodScale) => void
  label: string
  onPrev: () => void
  onToday: () => void
  onNext: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <div className="inline-flex divide-x divide-line overflow-hidden rounded-ctl border border-line-strong bg-surface shadow-card">
        {SCALES.map(([s, name]) => (
          <button
            key={s}
            type="button"
            className={`px-2.5 py-1 text-xs transition-colors ${
              scale === s ? 'bg-accent font-semibold text-white' : 'text-ink-soft hover:bg-sunken hover:text-ink'
            }`}
            onClick={() => onScale(s)}
          >{name}</button>
        ))}
      </div>
      <div className="inline-flex divide-x divide-line overflow-hidden rounded-ctl border border-line-strong bg-surface shadow-card">
        <button className="px-2 py-1 text-xs text-ink-soft transition-colors hover:bg-sunken hover:text-ink"
          onClick={onPrev} aria-label="이전">◀</button>
        <button className="px-2.5 py-1 text-xs font-medium transition-colors hover:bg-sunken"
          onClick={onToday}>오늘</button>
        <button className="px-2 py-1 text-xs text-ink-soft transition-colors hover:bg-sunken hover:text-ink"
          onClick={onNext} aria-label="다음">▶</button>
      </div>
      <span className="font-semibold tracking-tight">{label}</span>
    </div>
  )
}

// 기간 그리드의 날짜 머리글 텍스트 (월 단위는 날짜 숫자만)
export function dayHead(scale: PeriodScale, iso: string, weekdayNames: string[]): string {
  const dow = weekdayNames[new Date(`${iso}T00:00:00`).getDay()]
  if (scale === 'month') return `${Number(iso.slice(8))}`
  return `${dow} (${iso.slice(5)})`
}
