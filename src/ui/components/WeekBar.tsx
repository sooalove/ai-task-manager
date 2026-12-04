export function WeekBar({ week, onPrev, onToday, onNext }: {
  week: string[]
  onPrev: () => void
  onToday: () => void
  onNext: () => void
}) {
  return (
    <div className="mb-2 flex items-center gap-2 text-sm">
      <button className="rounded border px-2 py-0.5 hover:bg-gray-100" onClick={onPrev}>◀</button>
      <button className="rounded border px-2 py-0.5 hover:bg-gray-100" onClick={onToday}>이번 주</button>
      <button className="rounded border px-2 py-0.5 hover:bg-gray-100" onClick={onNext}>▶</button>
      <span className="font-medium">{week[0]} ~ {week[4]}</span>
    </div>
  )
}
