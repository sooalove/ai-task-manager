import { Fragment, useState, type DragEvent , type CSSProperties } from 'react'
import { addDays, differenceInCalendarDays } from 'date-fns'
import type { ID } from '../../types'
import { toDate, toISO } from '../../domain/dates'
import { effortOutlook } from '../../domain/effort'
import { dailyHoursForTask, memberDayLoads } from '../../domain/workload'
import { buildTaskViews, flattenViews, type TaskView } from '../../domain/progress'
import { fieldOptionLabel, headerFields } from '../../domain/customFields'
import { isSeriesLast } from '../../domain/recurrence'
import { isAtRisk } from '../../domain/risk'
import { partData, useAppStore } from '../../store/useAppStore'
import { barSpan } from '../ganttUtils'
import { DayPlanner, SLOTS } from '../components/DayPlanner'
import { ParentRail, RailLegend } from '../components/ParentRail'
import { PeriodBar } from '../components/PeriodBar'
import { ProgressBar } from '../components/ProgressBar'
import { TaskBar } from '../components/TaskBar'
import { TaskDetailPanel } from '../components/TaskDetailPanel'
import { SplitHandle, useSplitWidth } from '../components/SplitHandle'
import { TimelineHeader, TimelineScroller, TodayOverlay, barColStyle, timelineVars } from '../components/TimelineGrid'
import { CompleteDialog, TaskModal, type TaskModalState } from '../TaskModal'
import { fmtH, todayISO } from '../format'
import { usePeriod } from '../usePeriod'

// 제목 열 폭: 화면 폭에 따라 자동 조절 (좁을 때 좁게, 넓을 때 넉넉히)
const LABEL_W = 'clamp(120px, 18vw, 280px)'

function SummaryCard({ label, items, dot, note }: {
  label: string; items: TaskView[]; dot: string; note?: string
}) {
  const hours = items.reduce((s, v) => s + v.estimatedHours, 0)
  return (
    <div className="ui-card p-4">
      <div className="flex items-center gap-1.5">
        <span aria-hidden className={`h-2 w-2 rounded-full ${dot}`} />
        <span className="text-xs font-semibold text-ink-soft">{label}</span>
        {note && <span className="text-[11px] font-medium text-ink-faint">{note}</span>}
      </div>
      <div className="mt-1.5 text-[22px] font-bold tracking-tight">
        {items.length}건 <span className="text-sm font-medium text-ink-faint">/ {fmtH(hours)}</span>
      </div>
    </div>
  )
}

export function MyDashboard() {
  const store = useAppStore()
  const { tasks, members, settings, overrides } = partData(store.data)
  const me = store.data.currentMemberId
  const pd = usePeriod(settings)
  const today = todayISO()
  const [modal, setModal] = useState<TaskModalState | null>(null)
  const [completing, setCompleting] = useState<ID | null>(null)
  const [selectedId, setSelectedId] = useState<ID | null>(null)
  // 분할 폭 — 마우스로 끌어 조절하고 브라우저에 기억한다
  const [panelW, setPanelW] = useSplitWidth('ai-task-manager.split.panel', 360, 280, 640)
  const [listW, setListW] = useSplitWidth('ai-task-manager.split.day-list', 300, 220, 560)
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
  // 날짜 헤더에 보여줄 내 일자별 분량 합계 — 가동률과 같은 균등 분배,
  // '완료 제외'를 켜면 바와 같은 규칙으로 완료 TASK를 집계에서도 뺀다 (숫자 불일치 방지)
  const totalViews = hideDone ? buildTaskViews(tasks.filter((t) => t.status !== 'DONE')) : views
  const dayTotals = Object.fromEntries(
    memberDayLoads({ memberId: me, views: totalViews, dates: pd.days, overrides, settings, todayISO: today })
      .filter((l) => l.hours > 0)
      .map((l) => [l.date, l.hours]),
  )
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
  // 상위(묶음) TASK로 저장된 경우도 포함해 찾는다 — 하위 일괄 등록의 저장 결과가 상위 id이기 때문
  const savedView = savedId
    ? flattenViews(views).find((v) => v.task.id === savedId)
    : undefined
  // 상위 TASK는 하위 담당자들이 실제 수행자 — 내 담당 하위가 있으면 '내 것'으로 본다
  const savedIsMine = savedView?.isParent
    ? savedView.children.some((c) => c.task.assigneeId === me)
    : savedView?.task.assigneeId === me
  const savedInWeek = savedView ? inRange(savedView) : false
  const savedHidden = savedView && !(savedIsMine && savedInWeek)
  const savedChildCount = savedView?.isParent ? savedView.children.length : 0
  const savedAssigneeName = savedView?.isParent
    ? [...new Set(savedView.children.map((c) =>
        members.find((m) => m.id === c.task.assigneeId)?.name ?? '미배정'))].join(' · ')
    : savedView?.task.assigneeId
      ? members.find((m) => m.id === savedView.task.assigneeId)?.name ?? '알 수 없음'
      : '미배정'

  // 빈 상태 안내용: 보는 기간보다 앞에 있는 내 미완료 TASK (늦은 것부터)
  const prevPending = mine
    .filter((v) => v.status !== 'DONE' && v.endDate < firstDay)
    .sort((a, b) => b.startDate.localeCompare(a.startDate))

  // ── 실행 패널 선택 — 일 뷰는 항상 하나가 선택된 상태를 유지한다
  const visibleLeaves = groups.flatMap((g) => g.visible)
  // 실행 우선순위: 진행 중 → 지연 임박 → 예정 → 완료
  const rank = (v: TaskView) =>
    v.status === 'DONE' ? 3
      : v.status === 'IN_PROGRESS' ? 0
      : isAtRisk(v, today, settings) ? 1
      : 2
  const sortedLeaves = [...visibleLeaves].sort((a, b) =>
    rank(a) - rank(b) || a.endDate.localeCompare(b.endDate) ||
    b.estimatedHours - a.estimatedHours || a.task.title.localeCompare(b.task.title))
  const selectable = new Set([
    ...visibleLeaves.map((v) => v.task.id),
    ...groups.filter((g) => g.v.isParent).map((g) => g.v.task.id),
  ])
  const effectiveId = selectedId && selectable.has(selectedId)
    ? selectedId
    : pd.scale === 'day' ? (sortedLeaves[0]?.task.id ?? null) : null
  const selectedView = effectiveId
    ? flattenViews(views).find((v) => v.task.id === effectiveId) ?? null
    : null
  const panel = selectedView && (
    <TaskDetailPanel
      key={selectedView.task.id}
      view={selectedView} todayISO={today} settings={settings}
      onEdit={() => setModal({ mode: 'edit', taskId: selectedView.task.id })}
      onComplete={() => setCompleting(selectedView.task.id)}
      onSelect={setSelectedId}
    />
  )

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
            onClick={() => setSelectedId(v.task.id)}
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
              onClick={() => setSelectedId(v.task.id)}
            />
          </div>
        )}
      </div>
    </Fragment>
    )
  }

  // 일 뷰 리스트 행 — 상태는 왼쪽 3px 엣지로, 오른쪽은 그 날의 분량
  const EDGE = { done: 'bg-ink/25', risk: 'bg-risk', doing: 'bg-doing', todo: 'bg-todo' } as const
  const listRow = (v: TaskView) => {
    const state = v.status === 'DONE' ? 'done'
      : isAtRisk(v, today, settings) ? 'risk'
      : v.status === 'IN_PROGRESS' ? 'doing' : 'todo'
    const daily = dailyHoursForTask(v, settings)
    const dayH = daily.dates.includes(pd.days[0]) ? Math.round(daily.hoursPerDay * 10) / 10 : 0
    const sel = effectiveId === v.task.id
    const checks = v.task.checklist
    return (
      <div
        key={v.task.id} role="option" aria-selected={sel} tabIndex={0}
        draggable
        onDragStart={(e) => e.dataTransfer.setData('text/plain', v.task.id)}
        onClick={() => setSelectedId(v.task.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            if ((e.target as HTMLElement).tagName !== 'SELECT') { e.preventDefault(); setSelectedId(v.task.id) }
          }
        }}
        className={`relative flex w-full cursor-grab flex-col gap-1 rounded-ctl border py-2 pr-2 pl-3.5 text-left transition-colors active:cursor-grabbing ${
          sel ? 'border-line bg-sunken shadow-card' : 'border-transparent hover:bg-sunken/70'
        }`}
      >
        <span aria-hidden className={`absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-full ${EDGE[state]}`} />
        <span className="flex w-full min-w-0 items-center gap-1.5">
          <span className={`min-w-0 flex-1 truncate text-[13px] font-medium ${
            v.status === 'DONE' ? 'text-ink-faint line-through decoration-ink-faint/60' : ''
          }`}>{v.task.title}</span>
          {/* 드래그 대안 — 키보드·터치에서도 시간대에 배치할 수 있다 */}
          <select
            aria-label={`${v.task.title} 시간 선택`}
            className="field w-auto shrink-0 px-1 py-0.5 text-[11px]"
            value=""
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              if (e.target.value) store.setPlannedStart(v.task.id, pd.days[0], e.target.value)
            }}
          >
            <option value="">시간 배치</option>
            {SLOTS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <span className="shrink-0 text-xs font-semibold">
            {dayH > 0 ? `${dayH}h` : <span className="font-normal text-ink-faint/60">·</span>}
          </span>
        </span>
        <span className="flex w-full items-center gap-1.5">
          <span className="min-w-0 flex-1"><ProgressBar value={v.progress} /></span>
          {checks.length > 0 && (
            <span className="shrink-0 text-[10px] text-ink-faint">
              {checks.filter((c) => c.done).length}/{checks.length}
            </span>
          )}
        </span>
      </div>
    )
  }

  // 빈 상태 — 일 뷰(리스트)와 주/월 뷰(타임라인)가 같은 안내를 공유한다
  const emptyState = (
    <div className="flex flex-col items-center gap-2.5 py-8 text-center">
      <p className="m-0 text-sm text-ink-faint">이 기간에 배정된 TASK가 없습니다.</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {prevPending.length > 0 && (
          <button className="btn btn-ghost text-xs"
            onClick={() => pd.goTo(prevPending[0].startDate)}>
            ← 이전 기간 미완료 {prevPending.length}건 보기
          </button>
        )}
        {!pd.showsToday && (
          <button className="btn btn-ghost text-xs" onClick={pd.today}>오늘로 이동</button>
        )}
        <button className="btn btn-primary text-xs"
          onClick={() => setModal({ mode: 'create', prefill: { startDate: firstDay, endDate: firstDay } })}>
          + 이 기간에 TASK 등록
        </button>
      </div>
    </div>
  )

  return (
    <div
      className={`grid items-start gap-4 ${pd.scale === 'day' ? '' : 'xl:grid-cols-[minmax(0,1fr)_auto_var(--panel-w)]'}`}
      style={pd.scale === 'day' ? undefined : ({ '--panel-w': `${panelW}px` } as CSSProperties)}
    >
    <div className="flex min-w-0 flex-col gap-4">
      {savedHidden && savedView && (
        <div className="animate-pop-in flex flex-wrap items-center gap-2 rounded-ctl border border-notice-line bg-notice-bg px-3.5 py-2.5 text-sm text-notice-text">
          <span>✓ 저장됨: <b>{savedView.task.title}</b> —</span>
          {!savedIsMine ? (
            <span>
              {savedChildCount > 0
                ? `하위 ${savedChildCount}건은 ${savedAssigneeName} 담당이어서 내 일정에는 표시되지 않습니다. 파트 전체 화면에서 확인하세요.`
                : `담당자가 ${savedAssigneeName}이어서 내 일정에는 표시되지 않습니다. 파트 전체 화면에서 확인하세요.`}
            </span>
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
      {pd.scale === 'day' ? (
        // 일 뷰는 실행 화면 — 기간 집계 카드 대신 오늘 한 줄 요약
        <div className="ui-card flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
          <span className="font-semibold">{pd.showsToday ? '오늘 ' : ''}{pd.label}</span>
          <span className="text-ink-soft">할 일 <b className="text-ink">{sortedLeaves.filter((v) => v.status !== 'DONE').length}</b>건</span>
          <span className="text-ink-soft">분량 <b className="text-ink">{fmtH(dayTotals[pd.days[0]] ?? 0)}</b></span>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-3">
          <SummaryCard label="예정" items={buckets.todo} dot="bg-todo" note="내 TASK" />
          <SummaryCard label="진행 중" items={buckets.doing} dot="bg-doing" note="내 TASK" />
          <SummaryCard label="지연 임박" items={buckets.atRisk} dot="bg-risk" note="내 TASK" />
        </div>
      )}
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
            {pd.scale !== 'day' && groups.some((g) => g.v.isParent) && (
              <span className="hidden md:inline"><RailLegend /></span>
            )}
          </div>
          <button
            className="btn btn-primary"
            onClick={() => setModal({ mode: 'create' })}
          >+ 새 TASK 등록</button>
        </div>
        {pd.scale === 'day' ? (
          // 일 뷰 — 좌 리스트(무엇을) + 우 실행 패널(보고·기록). 간트는 하루짜리 열에선 정보가 없다
          <div
            className="grid items-start gap-4 lg:grid-cols-[var(--list-w)_auto_minmax(0,1fr)]"
            style={{ '--list-w': `${listW}px` } as CSSProperties}
          >
            <div className="flex min-w-0 flex-col gap-3">
              <div role="listbox" aria-label="오늘의 TASK" className="flex min-w-0 flex-col gap-1.5">
                {groups.length === 0 && emptyState}
                {groups.map((g) => {
                  // 시간대에 배치한 TASK는 리스트에서 빠지고 아래 플래너 블록으로 보인다
                  const unplaced = g.visible.filter((l) => !l.task.plannedStarts?.[pd.days[0]])
                  if (unplaced.length === 0) return null
                  return g.v.isParent ? (
                    <Fragment key={g.v.task.id}>
                      <div className="mt-2 flex min-w-0 items-center gap-1.5 px-1 first:mt-0">
                        <span className="min-w-0 truncate text-xs font-bold">{g.v.task.title}</span>
                        <span className="shrink-0 text-[10px] text-ink-faint">({unplaced.length})</span>
                      </div>
                      {unplaced.map((l) => listRow(l))}
                    </Fragment>
                  ) : (
                    listRow(unplaced[0])
                  )
                })}
                {groups.length > 0 &&
                  visibleLeaves.every((l) => l.task.plannedStarts?.[pd.days[0]]) && (
                  <p className="m-0 px-1 text-[11px] text-ink-faint">모두 시간대에 배치했습니다.</p>
                )}
              </div>
              {groups.length > 0 && (
                <div className="flex flex-col gap-1">
                  <p className="m-0 px-1 text-[11px] font-semibold text-ink-soft">
                    시간대 배치 <span className="font-normal text-ink-faint">— TASK를 끌어다 놓거나 '시간 배치'를 고르세요</span>
                  </p>
                  <DayPlanner
                    leaves={visibleLeaves} date={pd.days[0]} todayISO={today} settings={settings}
                    selectedId={effectiveId} onSelect={setSelectedId}
                    onPlace={(id, t) => {
                      store.setPlannedStart(id, pd.days[0], t)
                      if (t) setSelectedId(id)
                    }}
                  />
                </div>
              )}
              {/* 계획용 카드(미배정·지연 임박)는 주/월 뷰에 있다 — 일 뷰에선 건수와 이동 링크만 */}
              {(unassigned.length > 0 || riskyAll.length > 0) && (
                <p className="m-0 px-1 text-[11px] text-ink-faint">
                  {unassigned.length > 0 && `미배정 ${unassigned.length}건`}
                  {unassigned.length > 0 && riskyAll.length > 0 && ' · '}
                  {riskyAll.length > 0 && `파트 전체 지연 임박 ${riskyAll.length}건`}
                  {' — '}
                  <button className="font-medium text-accent underline underline-offset-2"
                    onClick={() => pd.setScale('week')}>주 뷰에서 보기</button>
                </p>
              )}
            </div>
            <SplitHandle
              label="오늘의 TASK 목록 너비 조절"
              value={listW} min={220} max={560} onChange={setListW}
              className="hidden self-stretch lg:flex"
            />
            <div className="min-w-0">
              {panel ?? (groups.length > 0 && (
                <p className="py-16 text-center text-sm text-ink-faint">
                  왼쪽에서 TASK를 고르면 상세와 기록 칸이 열립니다.
                </p>
              ))}
            </div>
          </div>
        ) : (
        <TimelineScroller className="overflow-x-auto" scrollToToday={pd.scale === 'month' && pd.showsToday}>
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
            <TimelineHeader days={pd.days} scale={pd.scale} today={today} label="TASK" dayTotals={dayTotals} />
            {groups.length === 0 && emptyState}
            <div data-testid="timeline-rows" className="pt-1">
            {groups.map((g) =>
              g.v.isParent ? (
                <Fragment key={g.v.task.id}>
                  <div className="tl-row mt-1.5 first:mt-0">
                    <div className="sticky left-0 z-10 flex min-w-0 items-center gap-1 bg-surface py-1 pr-2">
                      <button
                        className="btn-quiet h-6 w-6 shrink-0 rounded text-[10px] text-ink-faint"
                        aria-label={`${g.v.task.title} 하위 ${collapsed.has(g.v.task.id) ? '펼치기' : '접기'}`}
                        onClick={() => toggleCollapsed(g.v.task.id)}
                      >{collapsed.has(g.v.task.id) ? '▶' : '▼'}</button>
                      <button
                        className="min-w-0 truncate text-left text-xs font-bold text-ink underline-offset-2 hover:underline"
                        onClick={() => setSelectedId(g.v.task.id)}
                      >{g.v.task.title}</button>
                    <span className="shrink-0 text-[10px] text-ink-faint">
                        ({g.visible.length}) · {fmtH(g.v.estimatedHours)} · {g.v.progress}%
                    </span>
                    </div>
                    <ParentRail
                      view={g.v} days={pd.days}
                      atRisk={g.v.children.some((c) => isAtRisk(c, today, settings))}
                      onClick={() => setSelectedId(g.v.task.id)}
                    />
                  </div>
                  {!collapsed.has(g.v.task.id) &&
                    g.visible.map((l, i) => renderLeaf(l, i === g.visible.length - 1 ? '└' : '├'))}
                </Fragment>
              ) : (
                renderLeaf(g.visible[0])
              ))}
            </div>
          </div>
        </TimelineScroller>
        )}
      </div>
    </div>
      {pd.scale !== 'day' && (
        <SplitHandle
          label="실행 패널 너비 조절" invert
          value={panelW} min={280} max={640} onChange={setPanelW}
          className="hidden self-stretch xl:flex"
        />
      )}
      {pd.scale !== 'day' && (
      <aside className="flex min-w-0 flex-col gap-4">
        {panel}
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
          <h3 className="pb-2 text-sm font-bold">
            파트 전체 지연 임박 <span className="font-medium text-ink-faint">({riskyAll.length})</span>
          </h3>
          <p className="pb-2 text-[11px] leading-4 text-ink-faint">
            마감이 임박했거나, 남은 공수를 기한 내에 소화하기 어려운 TASK — 담당자와 무관하게 파트 전체를 봅니다.
          </p>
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
      )}
      {modal && <TaskModal state={modal} onClose={() => setModal(null)} onSwitch={setModal} onSaved={setSavedId} />}
      {completing && <CompleteDialog taskId={completing} onClose={() => setCompleting(null)} />}
    </div>
  )
}
