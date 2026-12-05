import { useState } from 'react'
import type { CycleType, ID, TaskStatus } from '../../types'
import { CYCLE_TYPES } from '../../types'
import { buildTaskViews, hasEffortVariance, type TaskView } from '../../domain/progress'
import { isAtRisk } from '../../domain/risk'
import { partData, useAppStore } from '../../store/useAppStore'
import { Badge } from '../components/Badge'
import { TaskBar } from '../components/TaskBar'
import { WeekBar } from '../components/WeekBar'
import { CompleteDialog, TaskModal, type TaskModalState } from '../TaskModal'
import { CYCLE_LABEL, fmtH, STATUS_LABEL, todayISO } from '../format'
import { useWeek } from '../useWeek'

export function PartTasksTab() {
  const store = useAppStore()
  const { tasks, members, settings } = partData(store.data)
  const wk = useWeek()
  const today = todayISO()
  const [statusFilter, setStatusFilter] = useState<'ALL' | TaskStatus>('ALL')
  const [cycleFilter, setCycleFilter] = useState<'ALL' | CycleType>('ALL')
  const [assigneeFilter, setAssigneeFilter] = useState<'ALL' | string>('ALL')
  const [riskOnly, setRiskOnly] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<ID>>(new Set())
  const [modal, setModal] = useState<TaskModalState | null>(null)
  const [completing, setCompleting] = useState<ID | null>(null)

  const matchesAssignee = (v: TaskView) =>
    assigneeFilter === 'ALL' ||
    v.task.assigneeId === assigneeFilter ||
    v.children.some((c) => c.task.assigneeId === assigneeFilter)

  const views = buildTaskViews(tasks).filter((v) =>
    (statusFilter === 'ALL' || v.status === statusFilter) &&
    (cycleFilter === 'ALL' || v.task.cycleType === cycleFilter) &&
    matchesAssignee(v) &&
    (!riskOnly || isAtRisk(v, today, settings) || v.children.some((c) => isAtRisk(c, today, settings))))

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

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <WeekBar week={wk.workWeek} onPrev={wk.prev} onToday={wk.today} onNext={wk.next} />
        <select className="field py-1 text-xs" value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | TaskStatus)}>
          <option value="ALL">전체 상태</option>
          {(['TODO', 'IN_PROGRESS', 'DONE'] as const).map((s) => (
            <option key={s} value={s}>{STATUS_LABEL[s]}</option>
          ))}
        </select>
        <select className="field py-1 text-xs" value={cycleFilter}
          onChange={(e) => setCycleFilter(e.target.value as 'ALL' | CycleType)}>
          <option value="ALL">주기 전체</option>
          {CYCLE_TYPES.map((c) => (
            <option key={c} value={c}>{CYCLE_LABEL[c]}</option>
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
          🚨 지연임박만
        </label>
        <button className="btn btn-primary ml-auto"
          onClick={() => setModal({ mode: 'create' })}>+ 새 TASK 등록</button>
      </div>
      <div className="ui-card flex flex-col p-4">
        {views.length === 0 && <p className="py-8 text-center text-sm text-ink-faint">조건에 맞는 TASK가 없습니다.</p>}
        {views.map((v) => (
          <div key={v.task.id} className="border-b border-line py-2 first:pt-0 last:border-b-0 last:pb-0">
            <div className="flex items-center gap-2 text-sm">
              {v.isParent ? (
                <button
                  className="btn-quiet w-5 rounded text-[10px] text-ink-faint"
                  onClick={() => toggle(v.task.id)}
                >
                  {collapsed.has(v.task.id) ? '▶' : '▼'}
                </button>
              ) : (
                <span className="w-5 text-center text-ink-faint">•</span>
              )}
              <Badge tone="blue">{CYCLE_LABEL[v.task.cycleType]}</Badge>
              <button className="truncate font-semibold underline-offset-2 hover:underline"
                onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}>
                {v.task.title}
              </button>
              <span className="text-xs text-ink-faint">
                (총 {fmtH(v.estimatedHours)} · {v.isParent ? '가중진행률' : '진행률'} {v.progress}%)
                {!v.isParent && ` · ${memberName(v.task.assigneeId)}`}
              </span>
              {isAtRisk(v, today, settings) && <Badge tone="red">🚨 지연 임박</Badge>}
              {varianceOf(v) && <Badge tone="yellow">⚠️ 공수 편차</Badge>}
              {!v.isParent && v.status !== 'DONE' && (
                <button className="btn btn-ghost ml-auto px-1.5 py-0.5 text-xs"
                  onClick={() => setCompleting(v.task.id)}>완료</button>
              )}
            </div>
            <TaskBar view={v} days={wk.workWeek} todayISO={today} settings={settings}
              onClick={() => setModal({ mode: 'edit', taskId: v.task.id })} />
            {v.isParent && !collapsed.has(v.task.id) && v.children.map((c, i) => (
              <div key={c.task.id} className="ml-6 border-l border-line-strong/50 pl-3">
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-xs text-ink-faint">{i === v.children.length - 1 ? '└─' : '├─'}</span>
                  <button className="truncate font-medium underline-offset-2 hover:underline"
                    onClick={() => setModal({ mode: 'edit', taskId: c.task.id })}>
                    {i + 1}. {c.task.title}
                  </button>
                  <span className="text-xs text-ink-faint">
                    (👤{memberName(c.task.assigneeId)} · {fmtH(c.estimatedHours)} · {c.progress}%)
                  </span>
                  {isAtRisk(c, today, settings) && <Badge tone="red">🚨</Badge>}
                  {hasEffortVariance(c.task, settings.varianceThresholdRatio) && (
                    <Badge tone="yellow">⚠️ 예상{fmtH(c.task.estimatedHours)}→실제{fmtH(c.task.actualHours ?? 0)}</Badge>
                  )}
                  {c.status !== 'DONE' && (
                    <button className="btn btn-ghost ml-auto px-1.5 py-0.5 text-xs"
                      onClick={() => setCompleting(c.task.id)}>완료</button>
                  )}
                </div>
                <TaskBar view={c} days={wk.workWeek} todayISO={today} settings={settings}
                  onClick={() => setModal({ mode: 'edit', taskId: c.task.id })} />
              </div>
            ))}
          </div>
        ))}
      </div>
      {modal && <TaskModal state={modal} onClose={() => setModal(null)} onSwitch={setModal} />}
      {completing && <CompleteDialog taskId={completing} onClose={() => setCompleting(null)} />}
    </div>
  )
}
