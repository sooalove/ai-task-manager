import type { PartSettings } from '../../types'
import { isAtRisk } from '../../domain/risk'
import type { TaskView } from '../../domain/progress'
import { barSpan } from '../ganttUtils'
import { fmtH } from '../format'
import { effortOutlook } from '../../domain/effort'

/* 상태별 외형: 연한 바탕 + 왼쪽 상태 모서리 + 진행률만큼 차오르는 속 채움 */
const LOOK = {
  done: {
    frame: 'border-line border-l-line bg-surface',
    fill: 'bg-ink/15',
    text: 'text-ink-faint line-through decoration-ink-faint/60',
  },
  risk: {
    frame: 'border-risk/25 border-l-risk bg-risk-soft',
    fill: 'bg-risk/40',
    text: 'text-risk-text',
  },
  doing: {
    frame: 'border-doing/20 border-l-doing bg-doing-soft',
    fill: 'bg-doing/40',
    text: 'text-doing-text',
  },
  todo: {
    frame: 'border-todo/25 border-l-todo bg-todo-soft',
    fill: 'bg-todo/35',
    text: 'text-todo-text',
  },
} as const

export function TaskBar({ view, days, todayISO, settings, onClick }: {
  view: TaskView
  days: string[]
  todayISO: string
  settings: PartSettings
  onClick?: () => void
}) {
  const span = barSpan(view, days)
  if (!span) return null
  const outlook = effortOutlook(view, todayISO, settings)
  const state =
    view.status === 'DONE' ? 'done'
    : isAtRisk(view, todayISO, settings) || outlook.severity === 'IMPOSSIBLE' ? 'risk'
    : view.status === 'IN_PROGRESS' ? 'doing'
    : 'todo'
  const effortNote =
    view.status === 'DONE' ? ''
    : outlook.severity === 'IMPOSSIBLE' ? ' · ⏱ 기한 내 불가'
    : outlook.severity === 'WARN' ? ` · ⏱ 일 ${fmtH(outlook.requiredPerDay)} 필요`
    : ''
  const look = LOOK[state]
  const progress = Math.min(100, Math.max(0, view.progress))
  // 열이 많은데 칸 수가 적으면(월 단위의 하루짜리 등) 글자가 들어갈 공간이 없다
  const narrow = span.span <= 2 && days.length > 7
  return (
    <div className="grid gap-px py-0.5" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
      <button
        type="button"
        onClick={onClick}
        style={{ gridColumn: `${span.col} / span ${span.span}` }}
        className={`group/bar relative isolate min-w-[12px] rounded-md border border-l-[3px] text-left text-xs transition-shadow hover:z-20 hover:shadow-raise ${
          narrow ? 'overflow-visible' : 'overflow-hidden'
        } ${look.frame}`}
        title={`${view.task.title} — ${fmtH(view.estimatedHours)} · ${view.progress}%`}
      >
        {state !== 'done' && progress > 0 && (
          <span aria-hidden
            className={`absolute inset-y-0 left-0 -z-10 overflow-hidden rounded-l-[2px] ${look.fill}`}
            style={{ width: `${progress}%` }} />
        )}
        <span className={`block truncate px-2 py-[5px] font-semibold ${look.text} ${narrow ? 'invisible' : ''}`}>
          {fmtH(view.estimatedHours)} · {view.progress}%{effortNote}
        </span>
        {narrow && (
          <span className={`pointer-events-none absolute left-1/2 top-1/2 z-30 hidden -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-md border border-line bg-surface px-1.5 py-0.5 text-[11px] font-semibold shadow-pop group-hover/bar:block ${look.text}`}>
            {fmtH(view.estimatedHours)} · {view.progress}%{effortNote}
          </span>
        )}
      </button>
    </div>
  )
}
