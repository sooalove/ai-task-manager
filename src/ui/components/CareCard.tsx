import { useState, type DragEvent } from 'react'
import type { CareBadge, CareItem } from '../../domain/care'
import type { ID } from '../../types'
import { fmtH } from '../format'

/**
 * 챙겨야 할 TASK — 파트 전체에서 ① 지연 위험 ② 미리 준비할 TASK를 한 카드로.
 * 색 규칙: 빨강 = 이미 문제 / 주황 = 조치 필요 / 파랑 = 다가오는 일.
 */

const BADGE_CLS: Record<`${CareBadge['tone']}-${'solid' | 'outline'}`, string> = {
  'risk-solid': 'bg-risk text-white',
  'risk-outline': 'border border-risk-text/40 text-risk-text',
  'warn-solid': 'bg-load-over text-white',
  'warn-outline': 'border border-load-over/60 text-load-over',
  'plan-solid': 'bg-doing text-white',
  'plan-outline': 'border border-doing-text/40 text-doing-text',
}

function Pill({ badge }: { badge: CareBadge }) {
  return (
    <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-1.5 py-px text-[10px] font-semibold ${
      BADGE_CLS[`${badge.tone}-${badge.solid ? 'solid' : 'outline'}`]}`}>
      {badge.label}
    </span>
  )
}

const VISIBLE = 5 // 섹션당 기본 노출 — 카드가 타임라인을 밀어내지 않게

function Section({ title, dot, items, empty, selectedId, meId, memberName, parentTitle, onSelect, onAssign, onDragStart, onDragEnd }: {
  title: string
  dot: string
  items: CareItem[]
  empty: string
  selectedId: ID | null
  meId?: ID
  memberName: (id?: ID) => string
  parentTitle: (id?: ID) => string | undefined
  onSelect: (id: ID) => void
  onAssign: (id: ID) => void
  onDragStart: (e: DragEvent, id: ID) => void
  onDragEnd: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? items : items.slice(0, VISIBLE)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="m-0 flex items-center gap-1.5 text-xs font-semibold text-ink-soft">
        <span aria-hidden className={`h-2 w-2 rounded-full ${dot}`} />
        {title} <span className="font-medium text-ink-faint">({items.length})</span>
      </p>
      {items.length === 0 && <p className="m-0 py-2 text-xs text-ink-faint">✓ {empty}</p>}
      <div className={`flex min-w-0 flex-col ${expanded ? 'max-h-80 overflow-y-auto' : ''}`}>
        {shown.map((item) => {
          const t = item.view.task
          const parent = parentTitle(t.parentTaskId)
          const assignee = t.assigneeId ? (t.assigneeId === meId ? '나' : memberName(t.assigneeId)) : null
          return (
            <div
              key={t.id}
              draggable={item.unassigned}
              data-testid={item.unassigned ? `drag-${t.id}` : undefined}
              onDragStart={(e) => item.unassigned && onDragStart(e, t.id)}
              onDragEnd={onDragEnd}
              className={`flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-sm transition-colors hover:bg-sunken ${
                selectedId === t.id ? 'bg-sunken shadow-[inset_2px_0_0_0_var(--color-doing,currentColor)]' : ''
              } ${item.unassigned ? 'cursor-grab active:cursor-grabbing' : ''}`}
            >
              <Pill badge={item.badge} />
              {item.unassigned && <Pill badge={{ label: '미배정', tone: 'warn', solid: true }} />}
              <button
                className="flex min-w-0 flex-1 items-baseline gap-1 text-left"
                onClick={() => onSelect(t.id)}
                title={`${parent ? `${parent} › ` : ''}${t.title} · ${fmtH(item.view.estimatedHours)}`}
              >
                {parent && <span className="hidden shrink-0 text-[11px] text-ink-faint sm:inline">{parent} ›</span>}
                <span className="min-w-0 truncate font-medium underline-offset-2 hover:underline">{t.title}</span>
              </button>
              {assignee && <span className="shrink-0 text-xs text-ink-faint">{assignee}</span>}
              <span className="shrink-0 text-xs text-ink-faint tabular-nums">{item.date.slice(5).replace('-', '/')}</span>
              {item.unassigned && (
                <button
                  className="btn btn-ghost shrink-0 px-2 py-0.5 text-[11px]"
                  onClick={(e) => { e.stopPropagation(); onAssign(t.id) }}
                >나에게 배정</button>
              )}
            </div>
          )
        })}
      </div>
      {items.length > VISIBLE && (
        <button
          className="self-start px-1.5 text-xs font-medium text-ink-soft underline-offset-2 hover:underline"
          onClick={() => setExpanded((v) => !v)}
        >{expanded ? '접기' : `+${items.length - VISIBLE}건 더보기`}</button>
      )}
    </div>
  )
}

export function CareCard({ risky, prepare, ...rowProps }: {
  risky: CareItem[]
  prepare: CareItem[]
  selectedId: ID | null
  meId?: ID
  memberName: (id?: ID) => string
  parentTitle: (id?: ID) => string | undefined
  onSelect: (id: ID) => void
  onAssign: (id: ID) => void
  onDragStart: (e: DragEvent, id: ID) => void
  onDragEnd: () => void
}) {
  const total = risky.length + prepare.length
  return (
    <section className="ui-card p-4">
      <div className="flex flex-wrap items-center gap-2 pb-1">
        <h3 className="text-sm font-bold">챙겨야 할 TASK</h3>
        <span className="text-sm font-medium text-ink-faint">({total})</span>
        <span className="rounded-full border border-line px-1.5 py-px text-[11px] text-ink-faint">파트 전체</span>
      </div>
      {total === 0 ? (
        // 카드는 숨기지 않는다 — '챙길 것 없음'도 파트장에게는 확인 가치가 있는 정보
        <p className="m-0 text-xs text-ink-faint">지금 챙길 TASK가 없습니다. 지연 위험이나 준비할 TASK가 생기면 여기에 표시됩니다.</p>
      ) : (
        <>
          <p className="m-0 pb-2.5 text-xs text-ink-faint">
            지연 위험이 있거나, 곧 시작해 미리 준비해야 하는 TASK를 파트 전체에서 모았습니다. 미배정 항목은 타임라인으로 끌어 배정할 수 있습니다.
          </p>
          <div className="grid items-start gap-x-5 gap-y-3 md:grid-cols-2">
            <Section
              title="지연 위험" dot="bg-risk" items={risky}
              empty="지연 위험 TASK가 없습니다. 모두 일정대로 진행 중입니다."
              {...rowProps}
            />
            <Section
              title="미리 준비" dot="bg-doing" items={prepare}
              empty="곧 시작할 예정 TASK와 미배정 TASK가 없습니다."
              {...rowProps}
            />
          </div>
        </>
      )}
    </section>
  )
}
