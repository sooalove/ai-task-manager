import { useEffect, useState, type DragEvent } from 'react'
import type { ID, PartSettings } from '../../types'
import type { TaskView } from '../../domain/progress'
import { dailyHoursForTask } from '../../domain/workload'
import { isAtRisk } from '../../domain/risk'

/* 구글 캘린더식 시간대 플래너 — 1시간 = 48px, 30분 스냅, 블록 높이 = 그 날 분량 */
const HOUR_PX = 48
const START_H = 8
const END_H = 20

const pad = (n: number) => String(n).padStart(2, '0')
/** 30분 간격 배치 슬롯 — 리스트의 '시간 선택'(드래그 대안)도 같은 목록을 쓴다 */
export const SLOTS: string[] = []
for (let h = START_H; h < END_H; h++) SLOTS.push(`${pad(h)}:00`, `${pad(h)}:30`)

const timeToY = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return (h + m / 60 - START_H) * HOUR_PX
}
const addHours = (t: string, hours: number) => {
  const [h, m] = t.split(':').map(Number)
  const total = h * 60 + m + Math.round(hours * 60)
  return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`
}

const TONE = {
  done: 'border-line border-l-ink/30 bg-ink/6 text-ink-faint',
  risk: 'border-risk/25 border-l-risk bg-risk-soft text-risk-text',
  doing: 'border-doing/25 border-l-doing bg-doing-soft text-doing-text',
  todo: 'border-todo/25 border-l-todo bg-todo-soft text-todo-text',
} as const

export function DayPlanner({ leaves, date, todayISO, settings, selectedId, onSelect, onPlace }: {
  /** 그 날의 내 실행 단위(leaf) 전체 — 배치 여부는 plannedStarts로 판단 */
  leaves: TaskView[]
  date: string
  todayISO: string
  settings: PartSettings
  selectedId: ID | null
  onSelect: (id: ID) => void
  /** time이 null이면 배치 해제 */
  onPlace: (id: ID, time: string | null) => void
}) {
  const [hover, setHover] = useState<string | null>(null)
  // 현재 시간 선 — 1분마다 자리를 옮긴다 (구글 캘린더식)
  const [, setMinuteTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setMinuteTick((x) => x + 1), 60_000)
    return () => clearInterval(t)
  }, [])
  const now = new Date()
  const nowHours = now.getHours() + now.getMinutes() / 60
  const nowY = date === todayISO && nowHours >= START_H && nowHours <= END_H
    ? (nowHours - START_H) * HOUR_PX
    : null

  // 공휴일 등 분배 대상이 아닌 날에도 총 공수가 아니라 하루 분량으로 그린다
  const blockHours = (v: TaskView) => dailyHoursForTask(v, settings).hoursPerDay
  const placed = leaves
    .filter((v) => v.task.plannedStarts?.[date])
    .sort((a, b) => a.task.plannedStarts![date].localeCompare(b.task.plannedStarts![date]))
  // 겹침 처리: 앞서 시작한 블록과 시간이 겹치면 한 단계씩 들여쓴다
  const indents = new Map<ID, number>()
  placed.forEach((v, i) => {
    const top = timeToY(v.task.plannedStarts![date])
    const bottom = top + blockHours(v) * HOUR_PX
    let n = 0
    for (let j = 0; j < i; j++) {
      const p = placed[j]
      const pTop = timeToY(p.task.plannedStarts![date])
      const pBottom = pTop + blockHours(p) * HOUR_PX
      if (top < pBottom && bottom > pTop) n = Math.max(n, (indents.get(p.task.id) ?? 0) + 1)
    }
    indents.set(v.task.id, n)
  })

  const drop = (e: DragEvent, slot: string) => {
    e.preventDefault()
    setHover(null)
    const id = e.dataTransfer.getData('text/plain')
    if (id) onPlace(id, slot)
  }

  return (
    <div className="flex gap-1">
      {/* 시간 라벨 열 */}
      <div className="relative w-9 shrink-0 text-right" style={{ height: (END_H - START_H) * HOUR_PX }}>
        {Array.from({ length: END_H - START_H }, (_, i) => START_H + i).map((h) => (
          <span key={h} className="absolute right-1 -translate-y-1/2 text-[10px] text-ink-faint"
            style={{ top: (h - START_H) * HOUR_PX }}>
            {h}시
          </span>
        ))}
      </div>
      {/* 그리드 + 블록 */}
      <div className="relative min-w-0 flex-1 overflow-hidden rounded-ctl border border-line bg-surface"
        style={{ height: (END_H - START_H) * HOUR_PX }}>
        {nowY !== null && (
          <div data-testid="now-line" aria-hidden className="pointer-events-none absolute inset-x-0 z-30" style={{ top: nowY }}>
            <span className="absolute top-[-4px] left-0 h-2.5 w-2.5 rounded-full bg-risk" />
            <span className="absolute inset-x-0 top-[-1px] h-[2px] bg-risk" />
          </div>
        )}
        {SLOTS.map((s) => (
          <div
            key={s}
            data-testid={`slot-${s}`}
            style={{ top: timeToY(s), height: HOUR_PX / 2 }}
            className={`absolute inset-x-0 transition-colors ${
              s.endsWith(':00') ? 'border-t border-line/70' : ''
            } ${hover === s ? 'bg-accent/10' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setHover(s) }}
            onDragLeave={() => setHover((prev) => (prev === s ? null : prev))}
            onDrop={(e) => drop(e, s)}
          />
        ))}
        {placed.map((v) => {
          const start = v.task.plannedStarts![date]
          const hours = blockHours(v)
          const state = v.status === 'DONE' ? 'done'
            : isAtRisk(v, todayISO, settings) ? 'risk'
            : v.status === 'IN_PROGRESS' ? 'doing' : 'todo'
          const indent = indents.get(v.task.id) ?? 0
          const sel = selectedId === v.task.id
          const top = timeToY(start)
          const fullH = Math.max(24, Math.round(hours * HOUR_PX))
          const maxH = (END_H - START_H) * HOUR_PX - top
          const clipped = fullH > maxH // 창(20시)을 넘으면 잘라 그리되, 넘침을 글로 알린다
          const height = Math.max(24, Math.min(fullH, maxH))
          return (
            <div
              key={v.task.id}
              data-testid={`plan-block-${v.task.id}`}
              role="button"
              tabIndex={0}
              aria-label={`${v.task.title} ${start} 배치 — Enter 선택, Delete 해제`}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('text/plain', v.task.id)}
              onClick={() => onSelect(v.task.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(v.task.id) }
                if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onPlace(v.task.id, null) }
              }}
              style={{ top, height, left: 4 + indent * 14, zIndex: 10 + indent }}
              className={`group/block absolute right-1 flex cursor-grab flex-col overflow-hidden rounded-md border border-l-[3px] px-2 py-1 text-left shadow-card transition-shadow active:cursor-grabbing ${
                TONE[state]
              } ${sel ? 'ring-2 ring-focus/50' : 'hover:shadow-raise'}`}
            >
              <span className="flex items-start gap-1">
                <span className={`min-w-0 flex-1 truncate text-xs font-semibold ${
                  v.status === 'DONE' ? 'line-through' : ''
                }`}>{v.task.title}</span>
                <button
                  aria-label="배치 해제"
                  className="btn-quiet -mt-0.5 -mr-1.5 h-6 w-6 shrink-0 rounded-full text-[11px] leading-none opacity-0 transition-opacity group-hover/block:opacity-100 focus:opacity-100"
                  onClick={(e) => { e.stopPropagation(); onPlace(v.task.id, null) }}
                >✕</button>
              </span>
              <span className="text-[10px] opacity-80">
                {start} ~ {addHours(start, hours)}
                {clipped && <b className="ml-1 text-notice-text">↓ 20시 이후 계속</b>}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
