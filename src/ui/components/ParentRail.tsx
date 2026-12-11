import type { TaskView } from '../../domain/progress'
import { barSpan } from '../ganttUtils'
import { barColStyle } from './TimelineGrid'
import { fmtH } from '../format'

/* 하루에 걸친 활성(미완료) 하위 수 → 잉크 농담. 사람이 구분 가능한 단계는 4개까지만 */
const DENSITY = ['bg-transparent', 'bg-accent/[0.08]', 'bg-accent/[0.15]', 'bg-accent/[0.22]'] as const

/** 레일 농담의 의미를 알려주는 한 줄 범례 — 상위 TASK가 보이는 타임라인 옆에 둔다 */
export function RailLegend() {
  return (
    <p className="m-0 flex items-center gap-1 text-[10px] text-ink-faint">
      <span aria-hidden className="inline-flex gap-px">
        <span className="h-2.5 w-2.5 rounded-[2px] border border-line bg-accent/[0.08]" />
        <span className="h-2.5 w-2.5 rounded-[2px] border border-line bg-accent/[0.15]" />
        <span className="h-2.5 w-2.5 rounded-[2px] border border-line bg-accent/[0.22]" />
      </span>
      상위 레일: 진한 칸일수록 그 날 겹치는 하위가 많습니다 (1·2·3+)
    </p>
  )
}

/**
 * 상위 TASK의 묶음 레일 — 상태색 없이 "하위가 어느 날 몇 건 몰렸는지"를 농담으로 보여준다.
 * 하위(TaskBar)와 형태 자체가 달라 계층이 한눈에 구분된다. 리스크만 테두리로 신호.
 */
export function ParentRail({ view, days, atRisk, onClick, fill }: {
  view: TaskView
  days: string[]
  atRisk?: boolean
  onClick?: () => void
  fill?: boolean
}) {
  const span = barSpan(view, days)
  if (!span) return null
  const spanDays = days.slice(span.col - 1, span.col - 1 + span.span)
  const activeCount = (d: string) =>
    view.children.filter((c) => c.status !== 'DONE' && c.startDate <= d && c.endDate >= d).length
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={`parent-rail-${view.task.id}`}
      style={fill ? undefined : barColStyle(span)}
      title={`${view.task.title} — 하위 ${view.children.length}건 · 총 ${fmtH(view.estimatedHours)} · ${view.progress}%`}
      className="relative flex h-[22px] w-full min-w-[12px] items-center self-center transition-shadow hover:z-20 hover:shadow-raise"
    >
      {/* 몸통 — 잉크워시. 상태색은 하위 바 전용, 상위는 리스크만 테두리로 */}
      <span
        aria-hidden
        className={`absolute inset-x-0 inset-y-[3px] rounded-md bg-ink/[0.03] ring-1 ring-inset ${
          atRisk ? 'ring-risk/35' : 'ring-line-strong/70'
        }`}
      />
      {/* 하루별 밀도 */}
      <span
        aria-hidden
        className="absolute inset-x-0 inset-y-[3px] grid overflow-hidden rounded-md"
        style={{ gridTemplateColumns: `repeat(${span.span}, minmax(0,1fr))` }}
      >
        {spanDays.map((d) => {
          const n = Math.min(3, activeCount(d))
          return <span key={d} data-density={n} className={DENSITY[n]} />
        })}
      </span>
      {/* 양끝 눈금 — 기간의 시작·끝을 못처럼 박는다 */}
      <span aria-hidden className="absolute inset-y-0 left-0 w-[2px] rounded-full bg-ink/40" />
      <span aria-hidden className="absolute inset-y-0 right-0 w-[2px] rounded-full bg-ink/40" />
    </button>
  )
}
