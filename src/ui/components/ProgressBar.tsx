export function ProgressBar({ value }: { value: number }) {
  const v = Math.min(100, Math.max(0, value))
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink/8">
      <div
        className={`h-full rounded-full transition-[width] duration-300 ${v >= 100 ? 'bg-ok-action' : 'bg-doing'}`}
        style={{ width: `${v}%` }}
      />
    </div>
  )
}
