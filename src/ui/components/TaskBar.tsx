import type { PartSettings } from '../../types'
import { isAtRisk } from '../../domain/risk'
import type { TaskView } from '../../domain/progress'
import { dailyHoursForTask } from '../../domain/workload'
import { barSpan } from '../ganttUtils'
import { fmtH } from '../format'
import { effortOutlook } from '../../domain/effort'
import { barColStyle } from './TimelineGrid'

/* 상태별 외형: 연한 바탕 + 왼쪽 상태 모서리 + 진행률만큼 차오르는 속 채움 */
const LOOK = {
  done: {
    frame: 'border-line border-l-ink/30 bg-ink/6',
    fill: 'bg-ink/12',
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

/** 바 색의 의미 설명 — 타임라인 헤더 옆에 둔다 (색이 혼자만 아는 약속이 되지 않게) */
export function BarLegend() {
  const items = [['todo', '예정'], ['doing', '진행 중'], ['risk', '지연 위험'], ['done', '완료']] as const
  return (
    <p data-testid="bar-legend" className="m-0 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] text-ink-faint">
      {items.map(([k, label]) => (
        <span key={k} className="inline-flex items-center gap-1">
          <span aria-hidden className={`inline-block h-2.5 w-4 rounded-[3px] border border-l-[3px] ${LOOK[k].frame}`} />
          {label}
        </span>
      ))}
      <span>· 바의 짙은 채움 = 진행률</span>
    </p>
  )
}

/**
 * TASK 바. 기본값은 tl-row 그리드의 직접 자식으로서 스스로 날짜 열에 자리잡는다.
 * 드래그 래퍼 등 부모가 이미 열 배치를 맡았다면 fill을 켜서 가로로 꽉 채운다.
 */
export function TaskBar({ view, days, todayISO, settings, onClick, fill }: {
  view: TaskView
  days: string[]
  todayISO: string
  settings: PartSettings
  onClick?: () => void
  fill?: boolean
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
  // 여러 날에 걸친 바: 총 공수 대신 하루 분량을 날짜 칸마다 표기 (가동률과 같은 균등 분배)
  const daily = dailyHoursForTask(view, settings)
  const perDay = span.span >= 2
  const spanDays = perDay ? days.slice(span.col - 1, span.col - 1 + span.span) : []
  const perDayLabel = `${Math.round(daily.hoursPerDay * 10) / 10}h`
  // 월 단위의 짧은 하루 바: 공수만 축약 표기하고, 전체 정보는 호버 팝업으로
  const narrow = span.span === 1 && days.length > 7
  return (
    <button
      type="button"
      onClick={onClick}
      style={fill ? undefined : barColStyle(span)}
      className={`group/bar relative isolate w-full min-w-[12px] self-center rounded-md border border-l-[3px] text-left text-xs transition-shadow hover:z-20 hover:shadow-raise ${
        narrow ? 'overflow-visible' : 'overflow-hidden'
      } ${look.frame}`}
      title={`${view.task.title} — 총 ${fmtH(view.estimatedHours)} · ${view.progress}%${effortNote}`}
    >
      {state === 'done' && (
        <span aria-hidden className={`absolute inset-0 -z-10 rounded-[2px] ${look.fill}`} />
      )}
      {state !== 'done' && progress > 0 && (
        <span aria-hidden
          className={`absolute inset-y-0 left-0 -z-10 overflow-hidden rounded-l-[2px] ${look.fill}`}
          style={{ width: `${progress}%` }} />
      )}
      {perDay ? (
        <span className="grid" style={{ gridTemplateColumns: `repeat(${span.span}, minmax(0,1fr))` }}>
          {spanDays.map((d) => (
            <span key={d} className={`truncate px-0.5 py-[5px] text-center text-[10px] font-semibold leading-4 ${look.text}`}>
              {daily.dates.includes(d) ? perDayLabel : ''}
            </span>
          ))}
        </span>
      ) : narrow ? (
        <span className={`block truncate px-1 py-[5px] text-center text-[10px] font-semibold leading-4 ${look.text}`}>
          {fmtH(view.estimatedHours)}
        </span>
      ) : (
        <span className={`block truncate px-2 py-[5px] font-semibold ${look.text}`}>
          {fmtH(view.estimatedHours)} · {view.progress}%{effortNote}
        </span>
      )}
      {narrow && (
        <span className={`pointer-events-none absolute left-1/2 top-full z-30 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-line bg-surface px-1.5 py-0.5 text-[11px] font-semibold shadow-pop group-hover/bar:block ${look.text}`}>
          {fmtH(view.estimatedHours)} · {view.progress}%{effortNote}
        </span>
      )}
    </button>
  )
}
