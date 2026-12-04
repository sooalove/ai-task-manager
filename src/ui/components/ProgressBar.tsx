export function ProgressBar({ value }: { value: number }) {
  const v = Math.min(100, Math.max(0, value))
  return (
    <div className="h-2 w-full rounded bg-gray-200">
      <div className="h-2 rounded bg-blue-500" style={{ width: `${v}%` }} />
    </div>
  )
}
