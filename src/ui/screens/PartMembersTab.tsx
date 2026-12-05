import { useState } from 'react'
import type { ID, Member } from '../../types'
import { buildTaskViews, flattenViews, hasEffortVariance } from '../../domain/progress'
import { isAtRisk } from '../../domain/risk'
import { memberDayLoads, weeklySummary, type DayLoad, type LoadStatus } from '../../domain/workload'
import { partData, useAppStore } from '../../store/useAppStore'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { TaskBar } from '../components/TaskBar'
import { PeriodBar, dayHead } from '../components/PeriodBar'
import { CompleteDialog, TaskModal, type TaskModalState } from '../TaskModal'
import { fmtH, todayISO } from '../format'
import { usePeriod, WEEKDAY_SHORT } from '../usePeriod'

const LOAD_CELL: Record<LoadStatus, string> = {
  OVERLOAD: 'bg-load-over-bg text-load-over-text',
  OK: 'bg-load-ok-bg text-load-ok-text',
  IDLE: 'bg-load-idle-bg text-load-idle-text',
}
const LOAD_TEXT: Record<LoadStatus, string> = {
  OVERLOAD: 'text-load-over-text',
  OK: 'text-load-ok-text',
  IDLE: 'text-load-idle-text',
}
const LOAD_ICON: Record<LoadStatus, string> = { OVERLOAD: '🔴', OK: '🟢', IDLE: '🟡' }
const LOAD_NAME: Record<LoadStatus, string> = { OVERLOAD: '과부하', OK: '적정', IDLE: '여유' }

type Filter = 'ALL' | 'OVERLOAD' | 'IDLE' | 'RISK'

function CapacityDialog({ member, date, onClose }: { member: Member; date: string; onClose: () => void }) {
  const store = useAppStore()
  const { settings, overrides } = partData(store.data)
  const current = overrides.find((o) => o.memberId === member.id && o.date === date)
  const [custom, setCustom] = useState(current?.availableHours ?? settings.standardDailyHours)
  const apply = (hours: number, label: '연차' | '반차' | '기타') => {
    store.setCapacity(member.id, date, hours, label)
    onClose()
  }
  return (
    <Modal title={`${member.name} · ${date} 가용 시간`} onClose={onClose}>
      <div className="flex flex-col gap-3 text-sm">
        {current && <p className="text-xs text-ink-soft">현재: {current.label} ({fmtH(current.availableHours)})</p>}
        <div className="flex gap-2">
          <button className="btn btn-ghost flex-1" onClick={() => apply(0, '연차')}>연차 (0h)</button>
          <button className="btn btn-ghost flex-1"
            onClick={() => apply(settings.standardDailyHours / 2, '반차')}>반차 ({fmtH(settings.standardDailyHours / 2)})</button>
        </div>
        <div className="flex items-center gap-2">
          <input type="number" step={0.5} min={0} className="field w-24"
            value={custom} onChange={(e) => setCustom(Number(e.target.value))} />
          <button className="btn btn-ghost" onClick={() => apply(custom, '기타')}>직접 지정</button>
          {current && (
            <button className="btn btn-danger ml-auto"
              onClick={() => { store.clearCapacity(member.id, date); onClose() }}>해제</button>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function PartMembersTab() {
  const store = useAppStore()
  const { members, tasks, settings, overrides } = partData(store.data)
  const pd = usePeriod()
  const today = todayISO()
  const [filter, setFilter] = useState<Filter>('ALL')
  const [capCell, setCapCell] = useState<{ member: Member; date: string } | null>(null)
  const [modal, setModal] = useState<TaskModalState | null>(null)
  const [completing, setCompleting] = useState<ID | null>(null)

  const views = buildTaskViews(tasks)
  const leaves = flattenViews(views).filter((v) => !v.isParent)
  const unassigned = leaves.filter((v) => !v.task.assigneeId)

  const rows = members.map((m) => {
    const loads = memberDayLoads({
      memberId: m.id, views, dates: pd.days, overrides, settings, todayISO: today,
    })
    const week = weeklySummary(loads, settings)
    const mine = leaves.filter((v) => v.task.assigneeId === m.id &&
      v.startDate <= pd.days[pd.days.length - 1] && v.endDate >= pd.days[0])
    const hasRisk = mine.some((v) => isAtRisk(v, today, settings))
    return { m, loads, week, mine, hasRisk }
  }).filter((r) =>
    filter === 'ALL' ? true
    : filter === 'OVERLOAD' ? r.week.status === 'OVERLOAD'
    : filter === 'IDLE' ? r.week.status === 'IDLE'
    : r.hasRisk)

  const filterBtn = (f: Filter, label: string) => (
    <button
      className={`chip ${filter === f ? 'chip-on' : ''}`}
      onClick={() => setFilter(f)}
    >{label}</button>
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <PeriodBar scale={pd.scale} onScale={pd.setScale} label={pd.label} onPrev={pd.prev} onToday={pd.today} onNext={pd.next} />
        <div className="ml-auto flex gap-1.5">
          {filterBtn('ALL', '전체 인원')}
          {filterBtn('OVERLOAD', '🔥 과부하만')}
          {filterBtn('IDLE', '🟡 여유만')}
          {filterBtn('RISK', '🚨 지연임박만')}
        </div>
      </div>
      <div className="ui-card overflow-x-auto">
        <div className="grid min-w-[800px]" style={{ gridTemplateColumns: `clamp(150px, 16vw, 240px) repeat(${pd.days.length}, minmax(0, 1fr))` }}>
          <div className="border-b border-line bg-sunken px-3 py-2 text-xs font-semibold text-ink-soft">파트원 (가동률)</div>
          {pd.days.map((d) => (
            <div
              key={d}
              className={`truncate border-b border-line bg-sunken px-1 py-2 text-center text-xs ${
                d === today ? 'font-bold text-doing' : 'font-medium text-ink-faint'
              }`}
            >
              {dayHead(pd.scale, d, WEEKDAY_SHORT)}
            </div>
          ))}
          {rows.map(({ m, loads, week, mine }) => (
            <div key={m.id} className="contents">
              <div className="flex items-center gap-2.5 border-b border-line px-3 py-2.5">
                <span
                  aria-hidden
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    m.role === 'LEADER' ? 'bg-accent text-white' : 'bg-accent-soft text-accent'
                  }`}
                >
                  {m.name.charAt(0)}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{m.name}{m.role === 'LEADER' ? ' (파트장)' : ''}</div>
                  <div className={`text-xs font-medium ${LOAD_TEXT[week.status]}`}>
                    {LOAD_ICON[week.status]} {LOAD_NAME[week.status]} (합 {fmtH(week.totalHours)})
                  </div>
                </div>
              </div>
              {loads.map((l: DayLoad) => (
                <button
                  key={l.date}
                  className={`border-b border-l border-line/70 px-1 py-2 text-center text-xs transition-shadow hover:shadow-[inset_0_0_0_2px_var(--color-focus)] ${LOAD_CELL[l.status]}`}
                  onClick={() => setCapCell({ member: m, date: l.date })}
                  title="클릭해서 연차·반차·가용시간 등록"
                >
                  <span className="font-semibold">{fmtH(l.hours)} {LOAD_ICON[l.status]}</span>
                  {l.capacityLabel && <div className="mt-0.5 text-[11px] font-bold">{l.capacityLabel}</div>}
                </button>
              ))}
              {mine.length > 0 && <div className="border-b border-line bg-surface px-3 py-1.5 last:border-b-0" style={{ gridColumn: '1 / -1' }}>
                {mine.map((v) => (
                  <div key={v.task.id} className="flex items-center gap-1.5">
                    <button
                      className={`w-[clamp(120px,18vw,280px)] shrink-0 truncate text-left text-xs font-medium underline-offset-2 hover:underline ${
                        v.status === 'DONE' ? 'text-ink-faint line-through decoration-ink-faint/60' : ''
                      }`}
                      onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}
                    >{v.task.title}</button>
                    <div className="min-w-0 flex-1">
                      <TaskBar view={v} days={pd.days} todayISO={today} settings={settings}
                        onClick={() => setModal({ mode: 'edit', taskId: v.task.id })} />
                    </div>
                    {hasEffortVariance(v.task, settings.varianceThresholdRatio) && <Badge tone="yellow">⚠️ 공수편차</Badge>}
                    {v.status !== 'DONE' && (
                      <button className="btn btn-ghost px-1.5 py-0.5 text-xs"
                        onClick={() => setCompleting(v.task.id)}>완료</button>
                    )}
                  </div>
                ))}
              </div>}
            </div>
          ))}
        </div>
      </div>
      {unassigned.length > 0 && (
        <div className="rounded-ctl border border-notice-line bg-notice-bg p-3.5 text-sm">
          <p className="mb-1.5 font-semibold text-notice-text">⚠️ 미배정 TASK {unassigned.length}건 — 담당자를 지정하세요</p>
          {unassigned.map((v) => (
            <button key={v.task.id} className="mr-2 text-xs font-medium text-doing-text underline decoration-doing/40 underline-offset-2 hover:decoration-doing"
              onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}>{v.task.title}</button>
          ))}
        </div>
      )}
      {capCell && <CapacityDialog member={capCell.member} date={capCell.date} onClose={() => setCapCell(null)} />}
      {modal && <TaskModal state={modal} onClose={() => setModal(null)} onSwitch={setModal} />}
      {completing && <CompleteDialog taskId={completing} onClose={() => setCompleting(null)} />}
    </div>
  )
}
