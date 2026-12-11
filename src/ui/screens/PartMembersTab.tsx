import { Fragment, useState } from 'react'
import type { ID, Member } from '../../types'
import { buildTaskViews, flattenViews, hasEffortVariance } from '../../domain/progress'
import { isAtRisk } from '../../domain/risk'
import { memberDayLoads, weeklySummary, type DayLoad, type LoadStatus } from '../../domain/workload'
import { partData, useAppStore } from '../../store/useAppStore'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { TaskBar } from '../components/TaskBar'
import { PeriodBar } from '../components/PeriodBar'
import { TimelineHeader, TimelineScroller, TodayOverlay, timelineVars, weekStartSet } from '../components/TimelineGrid'
import { CompleteDialog, TaskModal, type TaskModalState } from '../TaskModal'
import { fmtH, todayISO } from '../format'
import { usePeriod } from '../usePeriod'

// 제목 열 폭: 파트원 이름·가동률 요약이 들어간다
const LABEL_W = 'clamp(150px, 16vw, 240px)'

const LOAD_CELL: Record<LoadStatus, string> = {
  OVERLOAD: 'bg-load-over-bg text-load-over-text',
  OK: 'bg-load-ok-bg text-load-ok-text',
  IDLE: 'bg-load-idle-bg text-load-idle-text',
}
// 아무것도 배정되지 않은 날은 '여유'가 아니라 빈 칸 — 경고색이 반복되면 신호가 죽는다
const EMPTY_CELL = 'bg-surface text-ink-faint'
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

  // 월 단위: 주 시작(월요일) 열에 더 진한 경계선 — 주말 경계를 셀 테두리로도 표시
  const weekStarts = pd.scale === 'month' ? weekStartSet(pd.days) : new Set<number>()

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
        <span className="hidden text-xs text-ink-faint sm:inline">
          💡 가동률 칸을 클릭하면 연차·반차·가용시간을 등록할 수 있습니다
        </span>
        <div className="ml-auto flex gap-1.5">
          {filterBtn('ALL', '전체 인원')}
          {filterBtn('OVERLOAD', '🔥 과부하만')}
          {filterBtn('IDLE', '🟡 여유만')}
          {filterBtn('RISK', '🚨 지연 임박만')}
        </div>
      </div>
      <TimelineScroller className="ui-card max-h-[75vh] overflow-auto" scrollToToday={pd.scale === 'month' && pd.showsToday}>
        <div className="relative min-w-[800px]" style={timelineVars(pd.days, pd.scale, LABEL_W)}>
          <TodayOverlay days={pd.days} scale={pd.scale} today={today} />
          <TimelineHeader days={pd.days} scale={pd.scale} today={today} label="파트원 (가동률)" />
          {rows.map(({ m, loads, week, mine }) => (
            <Fragment key={m.id}>
              <div className="tl-row border-b border-line">
                <div className="sticky left-0 z-10 flex items-center gap-2.5 bg-surface px-3 py-2.5">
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
                    <div className={`text-xs font-medium ${week.totalHours === 0 ? 'text-ink-faint' : LOAD_TEXT[week.status]}`}>
                      {week.totalHours === 0
                        ? '배정 없음'
                        : <>{LOAD_ICON[week.status]} {LOAD_NAME[week.status]} (합 {fmtH(week.totalHours)})</>}
                    </div>
                  </div>
                </div>
                {loads.map((l: DayLoad, i: number) => (
                  <button
                    key={l.date}
                    className={`group/cell relative border-l px-1 py-2 text-center transition-shadow hover:shadow-[inset_0_0_0_2px_var(--color-focus)] ${
                      weekStarts.has(i) ? 'border-line-strong/80' : 'border-line/70'
                    } ${pd.scale === 'month' ? 'text-[11px]' : 'text-xs'} ${
                      l.hours === 0 ? EMPTY_CELL : LOAD_CELL[l.status]
                    }`}
                    onClick={() => setCapCell({ member: m, date: l.date })}
                    aria-label={`${m.name} ${l.date} 가용시간 설정`}
                    title={`${m.name} · ${l.date} — 배정 ${fmtH(l.hours)} / 가용 ${fmtH(l.availableHours)}\n클릭해서 연차·반차·가용시간 등록`}
                  >
                    <span className="font-semibold">
                      {l.hours === 0
                        ? <span className="text-ink-faint/70">·</span>
                        : <>{fmtH(l.hours)}{pd.scale !== 'month' && <> {LOAD_ICON[l.status]}</>}</>}
                    </span>
                    {/* 셀이 누를 수 있다는 단서 — 호버 시 + 표시 */}
                    <span aria-hidden className="pointer-events-none absolute right-0.5 top-0.5 hidden text-[9px] font-bold text-accent group-hover/cell:block">＋</span>
                    {l.capacityLabel && (
                      <div className={`mt-0.5 font-bold ${pd.scale === 'month' ? 'text-[10px]' : 'text-[11px]'}`}>{l.capacityLabel}</div>
                    )}
                  </button>
                ))}
              </div>
              {mine.map((v) => (
                <div key={v.task.id} className="tl-row border-b border-line last:border-b-0">
                  <div className="sticky left-0 z-10 flex min-w-0 items-center gap-1.5 bg-surface py-1 pl-5 pr-2">
                    <button
                      className={`min-w-0 flex-1 truncate text-left text-xs font-medium underline-offset-2 hover:underline ${
                        v.status === 'DONE' ? 'text-ink-faint line-through decoration-ink-faint/60' : ''
                      }`}
                      onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}
                    >{v.task.title}</button>
                    {hasEffortVariance(v.task, settings.varianceThresholdRatio) && <Badge tone="yellow">⚠️ 공수편차</Badge>}
                    {v.status !== 'DONE' && (
                      <button className="btn btn-ghost shrink-0 px-1.5 py-0.5 text-xs"
                        onClick={() => setCompleting(v.task.id)}>완료</button>
                    )}
                  </div>
                  <TaskBar view={v} days={pd.days} todayISO={today} settings={settings}
                    onClick={() => setModal({ mode: 'edit', taskId: v.task.id })} />
                </div>
              ))}
            </Fragment>
          ))}
        </div>
      </TimelineScroller>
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
