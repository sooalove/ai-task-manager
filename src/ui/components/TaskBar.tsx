import type { PartSettings } from '../../types'
import { isAtRisk } from '../../domain/risk'
import type { TaskView } from '../../domain/progress'
import { barSpan } from '../ganttUtils'
import { CYCLE_LABEL, fmtH } from '../format'

export function TaskBar({ view, days, todayISO, settings, onClick }: {
  view: TaskView
  days: string[]
  todayISO: string
  settings: PartSettings
  onClick?: () => void
}) {
  const span = barSpan(view, days)
  if (!span) return null
  const color =
    view.status === 'DONE' ? 'bg-gray-400'
    : isAtRisk(view, todayISO, settings) ? 'bg-red-500'
    : view.status === 'IN_PROGRESS' ? 'bg-blue-500'
    : 'bg-sky-400'
  return (
    <div className="grid gap-px py-0.5" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
      <button
        type="button"
        onClick={onClick}
        style={{ gridColumn: `${span.col} / span ${span.span}` }}
        className={`truncate rounded px-2 py-1 text-left text-xs text-white ${color}`}
        title={view.task.title}
      >
        {CYCLE_LABEL[view.task.cycleType]} {view.task.title} ({fmtH(view.estimatedHours)} · {view.progress}%)
      </button>
    </div>
  )
}
