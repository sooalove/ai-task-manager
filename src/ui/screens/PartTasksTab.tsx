import { useState } from 'react'
import type { ID, TaskStatus } from '../../types'
import { effortOutlook } from '../../domain/effort'
import { buildTaskViews, hasEffortVariance, type TaskView } from '../../domain/progress'
import { compareByField, fieldOptionLabel, headerFields } from '../../domain/customFields'
import { isSeriesLast } from '../../domain/recurrence'
import { isAtRisk } from '../../domain/risk'
import { partData, useAppStore } from '../../store/useAppStore'
import { Badge } from '../components/Badge'
import { barSpan } from '../ganttUtils'
import { ParentRail, RailLegend } from '../components/ParentRail'
import { BarLegend, TaskBar } from '../components/TaskBar'
import { PeriodBar } from '../components/PeriodBar'
import { TimelineHeader, TimelineScroller, TodayOverlay, timelineVars } from '../components/TimelineGrid'
import { CompleteDialog, TaskModal, type TaskModalState } from '../TaskModal'
import { fmtH, STATUS_LABEL, todayISO } from '../format'
import { usePeriod } from '../usePeriod'

// 제목 열 폭: TASK 제목·배지·담당자가 들어가므로 다른 화면보다 넉넉히
const LABEL_W = 'clamp(220px, 26vw, 440px)'

export function PartTasksTab() {
  const store = useAppStore()
  const { tasks, members, settings } = partData(store.data)
  const pd = usePeriod()
  const today = todayISO()
  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatus>('ALL')
  const [assigneeFilter, setAssigneeFilter] = useState<'ALL' | string>('ALL')
  const [riskOnly, setRiskOnly] = useState(false)
  const [hideDone, setHideDone] = useState(false)
  const [sortField, setSortField] = useState<string>('')
  const [collapsed, setCollapsed] = useState<Set<ID>>(new Set())
  const [modal, setModal] = useState<TaskModalState | null>(null)
  const [completing, setCompleting] = useState<ID | null>(null)
  const [savedId, setSavedId] = useState<ID | null>(null)

  const matchesAssignee = (v: TaskView) =>
    assigneeFilter === 'ALL' ||
    v.task.assigneeId === assigneeFilter ||
    v.children.some((c) => c.task.assigneeId === assigneeFilter)

  const heads = headerFields(settings.customFields)
  const views = buildTaskViews(tasks).filter((v) =>
    (statusFilter === 'ALL' || v.status === statusFilter) &&
    matchesAssignee(v) &&
    (!hideDone || v.status !== 'DONE') &&
    (!riskOnly || isAtRisk(v, today, settings) || v.children.some((c) => isAtRisk(c, today, settings))))

  if (sortField) {
    views.sort((a, b) => compareByField(settings.customFields, sortField, a.task.customFields, b.task.customFields))
  }

  const toggle = (id: ID) => {
    const next = new Set(collapsed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setCollapsed(next)
  }
  const memberName = (id?: string) => members.find((m) => m.id === id)?.name ?? '미배정'
  const varianceOf = (v: TaskView) =>
    hasEffortVariance(v.task, settings.varianceThresholdRatio) ||
    v.children.some((c) => hasEffortVariance(c.task, settings.varianceThresholdRatio))

  // 공수 대비 지연 예측 배지 (DONE 제외)
  const effortBadge = (v: TaskView) => {
    if (v.status === 'DONE') return null
    const o = effortOutlook(v, today, settings)
    if (o.severity === 'IMPOSSIBLE') return <Badge tone="red">⏱ 기한 내 불가</Badge>
    if (o.severity === 'WARN') return <Badge tone="yellow">⏱ 일 {fmtH(o.requiredPerDay)} 필요</Badge>
    return null
  }

  // 한 줄 = 공통 열 체계의 tl-row: 제목 열(1열) + 날짜 열에 자리잡는 바
  const row = (v: TaskView, depth: number, index?: number, total?: number) => (
    <div key={v.task.id} className="tl-row border-b border-line last:border-b-0">
      <div className="sticky left-0 z-10 flex min-w-0 items-center gap-2 bg-surface py-1.5 pr-3 text-sm" style={{ paddingLeft: 14 + depth * 20 }}>
        {depth === 0 ? (
          v.isParent ? (
            <button className="btn-quiet w-5 shrink-0 rounded text-[10px] text-ink-faint" onClick={() => toggle(v.task.id)}>
              {collapsed.has(v.task.id) ? '▶' : '▼'}
            </button>
          ) : (
            <span className="w-5 shrink-0 text-center text-ink-faint">•</span>
          )
        ) : (
          <span className="shrink-0 text-xs text-ink-faint">{index === (total ?? 0) - 1 ? '└' : '├'}</span>
        )}
        {heads.map((f) => {
          const label = fieldOptionLabel(settings.customFields, f.id, v.task.customFields?.[f.id])
          return label ? <Badge key={f.id} tone="blue">{label}</Badge> : null
        })}
        <button
          className={`min-w-0 truncate font-semibold underline-offset-2 hover:underline ${
            v.status === 'DONE' ? 'text-ink-faint line-through decoration-ink-faint/60' : ''
          }`}
          onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}>
          {v.task.title}
        </button>
        {!v.isParent && (
          <span className="shrink-0 text-xs text-ink-faint">{memberName(v.task.assigneeId)}</span>
        )}
        {isAtRisk(v, today, settings) && <Badge tone="red">🚨 지연 임박</Badge>}
        {effortBadge(v)}
        {varianceOf(v) && <Badge tone="yellow">⚠️ 공수편차</Badge>}
        {isSeriesLast(v.task, tasks) && <Badge tone="yellow">🔁 반복 끝</Badge>}
        {!barSpan(v, pd.days) && (
          <button
            className="shrink-0 rounded border border-line bg-sunken px-1.5 py-px text-[10px] font-semibold text-ink-soft transition-colors hover:border-accent hover:text-accent"
            title={`${v.startDate} ~ ${v.endDate} 일정 — 클릭하면 그 기간으로 이동합니다`}
            onClick={() => pd.goTo(v.startDate)}
          >
            {v.endDate < pd.days[0] ? '←' : '→'} {v.startDate.slice(5)}~{v.endDate.slice(5)}
          </button>
        )}
        {!v.isParent && v.status !== 'DONE' && (
          <button className="btn btn-ghost ml-auto shrink-0 px-1.5 py-0.5 text-xs"
            onClick={() => setCompleting(v.task.id)}>완료</button>
        )}
      </div>
      {v.isParent ? (
        <ParentRail
          view={v} days={pd.days}
          atRisk={v.children.some((c) => isAtRisk(c, today, settings))}
          onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}
        />
      ) : (
        <TaskBar view={v} days={pd.days} todayISO={today} settings={settings}
          onClick={() => setModal({ mode: 'edit', taskId: v.task.id })} />
      )}
    </div>
  )

  return (
    <div className="flex flex-col gap-3">
      {savedId && (() => {
        const saved = tasks.find((t) => t.id === savedId)
        if (!saved) return null
        const visible = views.some((v) => v.task.id === savedId || v.children.some((c) => c.task.id === savedId))
        return (
          <div className="animate-pop-in flex flex-wrap items-center gap-2 rounded-ctl border border-notice-line bg-notice-bg px-3.5 py-2 text-sm text-notice-text">
            <span>✓ 저장됨: <b>{saved.title}</b>{!visible && ' — 현재 필터·정렬 조건에는 보이지 않습니다.'}</span>
            <button className="btn-quiet ml-auto rounded-full px-1.5 text-notice-text" aria-label="안내 닫기"
              onClick={() => setSavedId(null)}>✕</button>
          </div>
        )
      })()}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <PeriodBar scale={pd.scale} onScale={pd.setScale} label={pd.label} onPrev={pd.prev} onToday={pd.today} onNext={pd.next} />
        <select className="field py-1 text-xs" value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | TaskStatus)}>
          <option value="ALL">전체 상태</option>
          {(['TODO', 'IN_PROGRESS', 'DONE'] as const).map((s) => (
            <option key={s} value={s}>{STATUS_LABEL[s]}</option>
          ))}
        </select>
        <select className="field py-1 text-xs" value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}>
          <option value="ALL">담당자 전체</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>
        <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-soft">
          <input type="checkbox" checked={riskOnly} onChange={(e) => setRiskOnly(e.target.checked)} />
          🚨 지연 임박만
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-soft">
          <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />
          완료 제외
        </label>
        <span className="hidden flex-col gap-0.5 md:flex">
          <BarLegend />
          {views.some((v) => v.isParent) && <RailLegend />}
        </span>
        {heads.length > 0 && (
          <select className="field py-1 text-xs" value={sortField} aria-label="정렬 기준"
            onChange={(e) => setSortField(e.target.value)}>
            <option value="">기본 순서</option>
            {heads.map((f) => (
              <option key={f.id} value={f.id}>{f.name} 순</option>
            ))}
          </select>
        )}
        <button className="btn btn-primary ml-auto"
          onClick={() => setModal({ mode: 'create' })}>+ 새 TASK 등록</button>
      </div>
      <TimelineScroller className="ui-card overflow-x-auto" scrollToToday={pd.scale === 'month' && pd.showsToday}>
        <div className="relative" style={timelineVars(pd.days, pd.scale, LABEL_W)}>
          <TodayOverlay days={pd.days} scale={pd.scale} today={today} />
          <TimelineHeader days={pd.days} scale={pd.scale} today={today} label="TASK" />
          {views.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <p className="m-0 text-sm text-ink-faint">조건에 맞는 TASK가 없습니다.</p>
              <button
                className="btn btn-ghost text-xs"
                onClick={() => {
                  setStatusFilter('ALL'); setAssigneeFilter('ALL'); setRiskOnly(false)
                  setHideDone(false); setSortField('')
                }}
              >필터 초기화</button>
            </div>
          )}
          {views.map((v) => (
            <div key={v.task.id} className="contents">
              {row(v, 0)}
              {v.isParent && !collapsed.has(v.task.id) &&
                v.children
                  .filter((c) => !hideDone || c.status !== 'DONE')
                  .map((c, i, arr) => row(c, 1, i, arr.length))}
            </div>
          ))}
        </div>
      </TimelineScroller>
      {modal && <TaskModal state={modal} onClose={() => setModal(null)} onSwitch={setModal} onSaved={setSavedId} />}
      {completing && <CompleteDialog taskId={completing} onClose={() => setCompleting(null)} />}
    </div>
  )
}
