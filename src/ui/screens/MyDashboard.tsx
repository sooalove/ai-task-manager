import { Fragment, useState, type DragEvent } from 'react'
import { addDays, differenceInCalendarDays } from 'date-fns'
import type { ID } from '../../types'
import { toDate, toISO } from '../../domain/dates'
import { effortOutlook } from '../../domain/effort'
import { buildTaskViews, flattenViews, type TaskView } from '../../domain/progress'
import { fieldOptionLabel, headerFields } from '../../domain/customFields'
import { isSeriesLast } from '../../domain/recurrence'
import { isAtRisk } from '../../domain/risk'
import { partData, useAppStore } from '../../store/useAppStore'
import { barSpan } from '../ganttUtils'
import { PeriodBar } from '../components/PeriodBar'
import { ProgressBar } from '../components/ProgressBar'
import { TaskBar } from '../components/TaskBar'
import { TimelineHeader, TodayOverlay, barColStyle, timelineVars } from '../components/TimelineGrid'
import { CompleteDialog, TaskModal, type TaskModalState } from '../TaskModal'
import { fmtH, STATUS_LABEL, todayISO } from '../format'
import { usePeriod } from '../usePeriod'

// 제목 열 폭: 화면 폭에 따라 자동 조절 (좁을 때 좁게, 넓을 때 넉넉히)
const LABEL_W = 'clamp(120px, 18vw, 280px)'

function SummaryCard({ label, items, dot }: { label: string; items: TaskView[]; dot: string }) {
  const hours = items.reduce((s, v) => s + v.estimatedHours, 0)
  return (
    <div className="ui-card p-4">
      <div className="flex items-center gap-1.5">
        <span aria-hidden className={`h-2 w-2 rounded-full ${dot}`} />
        <span className="text-xs font-semibold text-ink-soft">{label}</span>
      </div>
      <div className="mt-1.5 text-[22px] font-bold tracking-tight">
        {items.length}건 <span className="text-sm font-medium text-ink-faint">/ {fmtH(hours)}</span>
      </div>
    </div>
  )
}

export function MyDashboard() {
  const store = useAppStore()
  const { tasks, members, settings } = partData(store.data)
  const me = store.data.currentMemberId
  const pd = usePeriod()
  const today = todayISO()
  const [modal, setModal] = useState<TaskModalState | null>(null)
  const [completing, setCompleting] = useState<ID | null>(null)
  const [expanded, setExpanded] = useState<ID | null>(null)
  const [savedId, setSavedId] = useState<ID | null>(null)
  const [hideDone, setHideDone] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [dropHover, setDropHover] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<ID>>(new Set())

  if (!me) return <p className="text-sm text-ink-soft">상단에서 사용자를 선택하세요.</p>

  const firstDay = pd.days[0]
  const lastDay = pd.days[pd.days.length - 1]
  const inRange = (v: TaskView) => v.startDate <= lastDay && v.endDate >= firstDay

  const views = buildTaskViews(tasks)
  const mine = flattenViews(views).filter((v) => !v.isParent && v.task.assigneeId === me)
  const buckets = {
    todo: mine.filter((v) => v.status === 'TODO'),
    doing: mine.filter((v) => v.status === 'IN_PROGRESS'),
    atRisk: mine.filter((v) => isAtRisk(v, today, settings)),
  }

  // 파트 전체처럼 계층 표시: 내 담당 leaf를 상위 TASK 아래에 묶는다
  const groups = views
    .map((v) => {
      const myLeaves = v.isParent
        ? v.children.filter((c) => c.task.assigneeId === me)
        : v.task.assigneeId === me ? [v] : []
      const visible = myLeaves.filter((l) => inRange(l) && (!hideDone || l.status !== 'DONE'))
      return { v, visible }
    })
    .filter((g) => g.visible.length > 0)

  // 방금 저장한 TASK가 현재 화면 조건(내 담당·보는 기간) 밖이면 사유 안내
  const savedView = savedId
    ? flattenViews(views).find((v) => !v.isParent && v.task.id === savedId)
    : undefined
  const savedIsMine = savedView?.task.assigneeId === me
  const savedInWeek = savedView ? inRange(savedView) : false
  const savedHidden = savedView && !(savedIsMine && savedInWeek)
  const savedAssigneeName = savedView?.task.assigneeId
    ? members.find((m) => m.id === savedView.task.assigneeId)?.name ?? '알 수 없음'
    : '미배정'

  // 등록·조절 시 참고용: 파트 전체의 미배정 / 지연 위험 TASK
  const allLeaves = flattenViews(views).filter((v) => !v.isParent)
  const unassigned = allLeaves.filter((v) => !v.task.assigneeId && v.status !== 'DONE')
  const riskyAll = allLeaves.filter((v) =>
    v.status !== 'DONE' &&
    (isAtRisk(v, today, settings) || effortOutlook(v, today, settings).severity !== 'OK'))
  const memberName = (id?: string) => members.find((m) => m.id === id)?.name ?? '미배정'
  const heads = headerFields(settings.customFields)
  const headLabels = (v: TaskView) =>
    heads.map((f) => fieldOptionLabel(settings.customFields, f.id, v.task.customFields?.[f.id]))
      .filter((l): l is string => Boolean(l))

  // 패널에서 받은 일정을 타임라인 요일로 끌어다 놓기: 나에게 배정 + 기간 유지 이동
  const handleDrop = (e: DragEvent, date: string) => {
    e.preventDefault()
    setDragging(false)
    setDropHover(null)
    const id = e.dataTransfer.getData('text/plain')
    const t = tasks.find((x) => x.id === id)
    if (!t || !me) return
    const span = differenceInCalendarDays(toDate(t.endDate), toDate(t.startDate))
    store.updateTask(id, {
      assigneeId: me,
      startDate: date,
      endDate: toISO(addDays(toDate(date), span)),
    })
    setSavedId(id)
  }

  const toggleCollapsed = (id: ID) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const renderLeaf = (v: TaskView, tick?: '├' | '└') => {
    const sp = barSpan(v, pd.days)
    return (
    <Fragment key={v.task.id}>
      <div className="tl-row">
        <div className="sticky left-0 z-10 flex min-w-0 items-center bg-surface py-1 pr-2">
          {tick && <span className="w-4 shrink-0 text-center text-xs leading-none text-ink-faint">{tick}</span>}
          <button
            className={`min-w-0 flex-1 truncate text-left text-xs font-medium underline-offset-2 hover:underline ${
              v.status === 'DONE' ? 'text-ink-faint line-through decoration-ink-faint/60' : 'text-ink'
            }`}
            onClick={() => setExpanded(expanded === v.task.id ? null : v.task.id)}
          >
            {headLabels(v).map((l) => (
              <span key={l} className="mr-1 rounded bg-accent-soft px-1 py-0.5 text-[10px] font-semibold text-accent">{l}</span>
            ))}
            {isSeriesLast(v.task, tasks) && (
              <span className="mr-1 rounded bg-notice-bg px-1 py-0.5 text-[10px] font-semibold text-notice-text" title="반복 일정의 마지막 회차 — 이후 반복이 없습니다">🔁 반복 끝</span>
            )}
            {v.task.title}
          </button>
        </div>
        {sp && (
          <div
            className="flex min-w-0 items-center py-0.5"
            style={barColStyle(sp)}
            data-testid={`bar-drag-${v.task.id}`}
            draggable
            onDragStart={(e) => { e.dataTransfer.setData('text/plain', v.task.id); setDragging(true) }}
            onDragEnd={() => { setDragging(false); setDropHover(null) }}
          >
            <TaskBar
              fill view={v} days={pd.days} todayISO={today} settings={settings}
              onClick={() => setExpanded(expanded === v.task.id ? null : v.task.id)}
            />
          </div>
        )}
      </div>
      {expanded === v.task.id && (
        <div className="animate-fade-in sticky left-0 mb-2 flex max-w-2xl flex-col gap-2.5 rounded-ctl border border-line bg-sunken p-3 text-sm">
          <div className="flex items-center gap-2.5">
            <span className="text-xs text-ink-soft">{v.startDate} ~ {v.endDate} · {STATUS_LABEL[v.status]}</span>
            <div className="w-32"><ProgressBar value={v.progress} /></div>
            <span className="text-xs font-semibold">{v.progress}%</span>
            <div className="ml-auto flex gap-1.5">
              <button className="btn btn-ghost px-2 py-0.5 text-xs"
                onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}>편집</button>
              {v.status !== 'DONE' && (
                <button className="btn btn-success px-2 py-0.5 text-xs"
                  onClick={() => setCompleting(v.task.id)}>완료</button>
              )}
              {v.status === 'DONE' && (
                <button className="btn btn-ghost px-2 py-0.5 text-xs"
                  onClick={() => store.setStatus(v.task.id, 'IN_PROGRESS')}>완료 취소</button>
              )}
            </div>
          </div>
          {v.task.checklist.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              {v.task.checklist.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={c.done}
                    onChange={() => store.toggleChecklistItem(v.task.id, c.id)} />
                  <span className={c.done ? 'text-ink-faint line-through' : ''}>{c.text}</span>
                </label>
              ))}
            </div>
          ) : (
            v.status !== 'DONE' && (
              <label className="flex items-center gap-2 text-xs text-ink-soft">
                진행률 직접 입력
                <input type="number" min={0} max={100} className="field w-20 px-2 py-0.5"
                  value={v.progress}
                  onChange={(e) => store.setProgress(v.task.id, Number(e.target.value))} />
                %
                {v.status === 'TODO' && (
                  <button className="btn btn-ghost px-2 py-0.5 text-xs"
                    onClick={() => store.setStatus(v.task.id, 'IN_PROGRESS')}>시작</button>
                )}
              </label>
            )
          )}
        </div>
      )}
    </Fragment>
    )
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
    <div className="flex min-w-0 flex-col gap-4">
      {savedHidden && savedView && (
        <div className="animate-pop-in flex flex-wrap items-center gap-2 rounded-ctl border border-notice-line bg-notice-bg px-3.5 py-2.5 text-sm text-notice-text">
          <span>✓ 저장됨: <b>{savedView.task.title}</b> —</span>
          {!savedIsMine ? (
            <span>담당자가 {savedAssigneeName}이어서 내 일정에는 표시되지 않습니다. 파트 전체 화면에서 확인하세요.</span>
          ) : (
            <>
              <span>{savedView.startDate}~{savedView.endDate} 일정이라 지금 보는 주에는 없습니다.</span>
              <button
                className="rounded-md border border-notice-line bg-surface px-2 py-0.5 text-xs font-medium transition-colors hover:bg-notice-bg"
                onClick={() => pd.goTo(savedView.startDate)}
              >해당 주로 보기</button>
            </>
          )}
          <button className="btn-quiet ml-auto rounded-full px-1.5 text-notice-text" aria-label="안내 닫기"
            onClick={() => setSavedId(null)}>✕</button>
        </div>
      )}
      <div className="grid grid-cols-3 gap-3">
        <SummaryCard label="예정" items={buckets.todo} dot="bg-todo" />
        <SummaryCard label="진행 중" items={buckets.doing} dot="bg-doing" />
        <SummaryCard label="지연 임박" items={buckets.atRisk} dot="bg-risk" />
      </div>
      <div className="ui-card p-4">
        <div className="flex items-center justify-between gap-2 pb-3">
          <div className="flex flex-wrap items-center gap-4">
            <PeriodBar
              scale={pd.scale} onScale={pd.setScale} label={pd.label}
              onPrev={pd.prev} onToday={pd.today} onNext={pd.next}
            />
            <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-soft">
              <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} />
              완료 제외
            </label>
          </div>
          <button
            className="btn btn-primary"
            onClick={() => setModal({ mode: 'create' })}
          >+ 새 TASK 등록</button>
        </div>
        <div className="overflow-x-auto">
          <div className="relative" style={timelineVars(pd.days, pd.scale, LABEL_W)}>
            <TodayOverlay days={pd.days} scale={pd.scale} today={today} />
            {dragging && (
              <div className="tl-row absolute inset-0 z-30">
                {pd.days.map((d, i) => (
                  <div
                    key={d}
                    style={{ gridColumn: i + 2 }}
                    data-testid={`drop-${d}`}
                    onDragOver={(e) => { e.preventDefault(); setDropHover(d) }}
                    onDragLeave={() => setDropHover(null)}
                    onDrop={(e) => handleDrop(e, d)}
                    className={`rounded-md border-2 border-dashed transition-colors ${
                      dropHover === d ? 'border-accent bg-accent/10' : 'border-line'
                    }`}
                  />
                ))}
              </div>
            )}
            <TimelineHeader days={pd.days} scale={pd.scale} today={today} label="TASK" />
            {groups.length === 0 && <p className="py-8 text-center text-sm text-ink-faint">이 기간에 배정된 TASK가 없습니다.</p>}
            <div data-testid="timeline-rows" className="pt-1">
            {groups.map((g) =>
              g.v.isParent ? (
                <Fragment key={g.v.task.id}>
                  <div className="tl-row mt-1.5 first:mt-0">
                    <div className="sticky left-0 z-10 flex min-w-0 items-center gap-1 bg-surface py-1 pr-2">
                      <button
                        className="btn-quiet w-4 shrink-0 rounded text-[10px] text-ink-faint"
                        aria-label={`${g.v.task.title} 하위 ${collapsed.has(g.v.task.id) ? '펼치기' : '접기'}`}
                        onClick={() => toggleCollapsed(g.v.task.id)}
                      >{collapsed.has(g.v.task.id) ? '▶' : '▼'}</button>
                      <button
                        className="min-w-0 truncate text-left text-xs font-bold text-ink underline-offset-2 hover:underline"
                        onClick={() => setModal({ mode: 'edit', taskId: g.v.task.id })}
                      >{g.v.task.title}</button>
                      <span className="shrink-0 text-[10px] text-ink-faint">({g.visible.length})</span>
                    </div>
                    <TaskBar view={g.v} days={pd.days} todayISO={today} settings={settings}
                      onClick={() => setModal({ mode: 'edit', taskId: g.v.task.id })} />
                  </div>
                  {!collapsed.has(g.v.task.id) &&
                    g.visible.map((l, i) => renderLeaf(l, i === g.visible.length - 1 ? '└' : '├'))}
                </Fragment>
              ) : (
                renderLeaf(g.visible[0])
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
      <aside className="flex min-w-0 flex-col gap-4">
        <div className="ui-card p-4">
          <h3 className="pb-2 text-sm font-bold">미배정 TASK <span className="font-medium text-ink-faint">({unassigned.length})</span></h3>
          <p className="pb-2 text-[11px] text-ink-faint">항목을 왼쪽 타임라인의 요일로 끌어다 놓으면 나에게 배정됩니다.</p>
          {unassigned.length === 0 && <p className="text-xs text-ink-faint">없음 — 모두 배정되어 있습니다.</p>}
          <div className="flex flex-col gap-2">
            {unassigned.map((v) => (
              <div
                key={v.task.id}
                data-testid={`drag-${v.task.id}`}
                draggable
                onDragStart={(e) => { e.dataTransfer.setData('text/plain', v.task.id); setDragging(true) }}
                onDragEnd={() => { setDragging(false); setDropHover(null) }}
                className="flex cursor-grab items-center gap-2 text-sm active:cursor-grabbing">
                <button className="min-w-0 flex-1 truncate text-left font-medium underline-offset-2 hover:underline"
                  onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}>{v.task.title}</button>
                <span className="shrink-0 text-[11px] text-ink-faint">
                  {v.startDate.slice(5)}~{v.endDate.slice(5)} · {fmtH(v.estimatedHours)}
                </span>
                <button className="btn btn-ghost shrink-0 px-2 py-0.5 text-xs"
                  onClick={() => store.updateTask(v.task.id, { assigneeId: me })}>나에게 배정</button>
              </div>
            ))}
          </div>
        </div>
        <div className="ui-card p-4">
          <h3 className="pb-2 text-sm font-bold">지연 위험 <span className="font-medium text-ink-faint">({riskyAll.length})</span></h3>
          {riskyAll.length === 0 && <p className="text-xs text-ink-faint">없음 — 모든 TASK가 일정 안에 있습니다.</p>}
          <div className="flex flex-col gap-2">
            {riskyAll.map((v) => {
              const o = effortOutlook(v, today, settings)
              const label =
                o.severity === 'IMPOSSIBLE' ? '기한 내 불가'
                : o.severity === 'WARN' ? `일 ${fmtH(o.requiredPerDay)} 필요`
                : '마감 임박'
              return (
                <div key={v.task.id} className="flex items-center gap-2 text-sm">
                  <button className="min-w-0 flex-1 truncate text-left font-medium underline-offset-2 hover:underline"
                    onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}>{v.task.title}</button>
                  <span className="shrink-0 text-[11px] text-ink-faint">{memberName(v.task.assigneeId)}</span>
                  <span className={`shrink-0 text-[11px] font-semibold ${o.severity === 'IMPOSSIBLE' ? 'text-risk-text' : o.severity === 'WARN' ? 'text-load-over' : 'text-risk-text'}`}>
                    {label}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </aside>
      {modal && <TaskModal state={modal} onClose={() => setModal(null)} onSwitch={setModal} onSaved={setSavedId} />}
      {completing && <CompleteDialog taskId={completing} onClose={() => setCompleting(null)} />}
    </div>
  )
}
