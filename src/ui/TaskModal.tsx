import { useMemo, useState } from 'react'
import { addDays } from 'date-fns'
import type { ChecklistItem, CycleType, ID } from '../types'
import { CYCLE_TYPES } from '../types'
import { countWorkingDays, nextWorkingDayOnOrAfter, toDate, toISO, weekDatesOf, weekendAdjustedAnchor } from '../domain/dates'
import { buildTaskViews } from '../domain/progress'
import { partData, useAppStore, type TaskInput } from '../store/useAppStore'
import { Badge } from './components/Badge'
import { Modal } from './components/Modal'
import { CYCLE_LABEL, fmtH, todayISO } from './format'

export type TaskModalState =
  | { mode: 'create'; parentTaskId?: ID; prefill?: Partial<TaskInput> }
  | { mode: 'edit'; taskId: ID }

const CYCLE_NAME: Record<CycleType, string> = {
  SINGLE: '단일', DAILY: '일별', WEEKLY: '주별', MONTHLY: '월별',
  QUARTERLY: '분기별', SEMI_ANNUAL: '반기별', ANNUAL: '년별', ONGOING: '상시',
}

function TaskModalInner({ state, onClose, onSwitch, onSaved }: {
  state: TaskModalState
  onClose: () => void
  onSwitch: (next: TaskModalState) => void
  onSaved?: (id: ID) => void
}) {
  const store = useAppStore()
  const { tasks, members, settings, templates } = partData(store.data)
  const editing = state.mode === 'edit' ? tasks.find((t) => t.id === state.taskId) : undefined
  const prefill = state.mode === 'create' ? state.prefill : undefined
  const parentTaskId = state.mode === 'create' ? state.parentTaskId : editing?.parentTaskId
  const parentTask = parentTaskId ? tasks.find((t) => t.id === parentTaskId) : undefined
  const children = editing ? tasks.filter((t) => t.parentTaskId === editing.id) : []
  const isParent = children.length > 0
  const view = useMemo(
    () => (editing ? buildTaskViews(tasks).find((v) => v.task.id === editing.id) : undefined),
    [editing, tasks],
  )

  const [title, setTitle] = useState(editing?.title ?? prefill?.title ?? '')
  const [description, setDescription] = useState(editing?.description ?? prefill?.description ?? '')
  const [prerequisites, setPrerequisites] = useState(editing?.prerequisites ?? prefill?.prerequisites ?? '')
  const [cycleType, setCycleType] = useState<CycleType>(
    editing?.cycleType ?? prefill?.cycleType ?? parentTask?.cycleType ?? 'SINGLE',
  )
  // 스마트 기본값: 하위는 부모 담당자, 그 외엔 로그인한 나
  const [assigneeId, setAssigneeId] = useState(
    editing ? (editing.assigneeId ?? '')
      : prefill ? (prefill.assigneeId ?? '') // 복제: 원본의 미배정 상태 보존
        : (parentTask?.assigneeId ?? store.data.loggedInMemberId ?? store.data.currentMemberId ?? ''),
  )
  // 기본 날짜: 오늘이 비영업일(주말·공휴일)이면 다음 영업일
  const defaultDate = nextWorkingDayOnOrAfter(todayISO(), settings)
  const [startDate, setStartDate] = useState(editing?.startDate ?? prefill?.startDate ?? defaultDate)
  const [endDate, setEndDate] = useState(editing?.endDate ?? prefill?.endDate ?? defaultDate)
  const [estimatedHours, setEstimatedHours] = useState(editing?.estimatedHours ?? prefill?.estimatedHours ?? 1)
  const [progress, setProgress] = useState(editing?.progress ?? prefill?.progress ?? 0)
  const [checklist, setChecklist] = useState<ChecklistItem[]>(editing?.checklist ?? prefill?.checklist ?? [])
  const [newItem, setNewItem] = useState('')
  const [showCo, setShowCo] = useState(false)
  const [splitN, setSplitN] = useState(2)
  const [coAssignees, setCoAssignees] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  const enabledCycles = CYCLE_TYPES.filter((c) => settings.enabledCycleTypes.includes(c))

  const changeStartDate = (v: string) => {
    setStartDate(v)
    if (endDate < v) setEndDate(v) // 마감일 자동 보정
  }
  const setRange = (s: string, e: string) => {
    setStartDate(s)
    setEndDate(e)
  }
  // 주말에는 '이번 주' = 다가오는 주 (주간 그리드와 동일 기준)
  const weekAnchor = weekendAdjustedAnchor(todayISO())
  const presetThisWeek = () => {
    const w = weekDatesOf(weekAnchor)
    setRange(w[0], w[4])
  }
  const presetNextWeek = () => {
    const w = weekDatesOf(toISO(addDays(toDate(weekAnchor), 7)))
    setRange(w[0], w[4])
  }
  const nudgeHours = (dir: 1 | -1) => {
    const unit = settings.hourUnit
    setEstimatedHours((h) => Math.max(unit, Math.round((h + dir * unit) * 10) / 10))
  }
  const loadTemplate = (tplId: string) => {
    const tpl = templates.find((t) => t.id === tplId)
    if (!tpl) return
    setTitle(tpl.title)
    setDescription(tpl.description ?? '')
    setPrerequisites(tpl.prerequisites ?? '')
    setCycleType(tpl.cycleType)
    setEstimatedHours(tpl.estimatedHours)
    setChecklist(tpl.checklist.map((c) => ({ id: crypto.randomUUID(), text: c.text, done: false })))
    if (tpl.defaultAssigneeId) setAssigneeId(tpl.defaultAssigneeId)
  }

  const save = () => {
    if (!isParent && countWorkingDays(startDate, endDate, settings) === 0) {
      if (!window.confirm('기간 내 영업일이 0일입니다. 부하는 시작일 하루에 집중 배분됩니다. 저장할까요?')) return
    }
    const input: Partial<TaskInput> = {
      title, description: description || undefined, prerequisites: prerequisites || undefined,
      cycleType, assigneeId: assigneeId || undefined,
      startDate, endDate, estimatedHours, progress, checklist,
    }
    if (editing) {
      const result = store.updateTask(editing.id, input)
      if (!result.ok) {
        setError(result.error)
        return
      }
      onSaved?.(editing.id)
    } else {
      const coIds = !parentTaskId ? coAssignees.filter((id) => id !== assigneeId) : []
      const result = coIds.length > 0
        ? store.createTaskForAssignees(
            { ...(input as TaskInput), parentTaskId: undefined },
            [assigneeId, ...coIds].filter(Boolean))
        : store.createTask({ ...(input as TaskInput), parentTaskId })
      if (!result.ok) {
        setError(result.error)
        return
      }
      onSaved?.(result.id)
    }
    onClose()
  }

  const duplicate = () => {
    if (!editing) return
    onSwitch({
      mode: 'create',
      parentTaskId: editing.parentTaskId,
      prefill: {
        title: `${editing.title} (사본)`,
        description: editing.description,
        prerequisites: editing.prerequisites,
        cycleType: editing.cycleType,
        assigneeId: editing.assigneeId,
        startDate: editing.startDate,
        endDate: editing.endDate,
        estimatedHours: editing.estimatedHours,
        progress: 0,
        checklist: editing.checklist.map((c) => ({ id: crypto.randomUUID(), text: c.text, done: false })),
      },
    })
  }

  const remove = () => {
    if (!editing) return
    const msg = isParent
      ? '이 TASK와 하위 TASK가 모두 삭제됩니다. 계속할까요?'
      : '이 TASK를 삭제할까요?'
    if (window.confirm(msg)) {
      store.deleteTask(editing.id)
      onClose()
    }
  }

  return (
    <Modal
      title={editing ? 'TASK 편집' : parentTaskId ? '하위 TASK 등록' : '새 TASK 등록'}
      onClose={onClose}
    >
      <div
        className="flex flex-col gap-3.5 text-sm"
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') save()
        }}
      >
        {!editing && !parentTaskId && templates.length > 0 && (
          <label className="flex items-center gap-2 rounded-ctl border border-accent-soft bg-accent-soft/60 px-2.5 py-2 text-xs font-semibold text-accent">
            템플릿에서 불러오기
            <select
              className="field flex-1 font-normal"
              defaultValue=""
              onChange={(e) => loadTemplate(e.target.value)}
            >
              <option value="">(선택 안 함)</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>{CYCLE_NAME[t.cycleType]} · {t.title}</option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="field-label">제목</span>
          <input
            autoFocus
            className={`field ${error && !title.trim() ? 'border-risk' : ''}`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="field-label">상세 내용</span>
          <textarea className="field" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="field-label">필요 사항 (착수·완료 전 필요한 권한·데이터·선행 작업)</span>
          <textarea className="field" rows={2} value={prerequisites} onChange={(e) => setPrerequisites(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          {!parentTaskId && (
            <label className="flex flex-col gap-1.5">
              <span className="field-label">업무 주기</span>
              <select className="field" value={cycleType} onChange={(e) => setCycleType(e.target.value as CycleType)}>
                {enabledCycles.map((c) => (
                  <option key={c} value={c}>{CYCLE_NAME[c]}</option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="field-label">담당자{parentTaskId ? ' (필수)' : isParent ? ' (대표 책임자)' : ''}</span>
            <select className="field" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
              <option value="">미배정</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </label>
        </div>
        {!editing && !parentTaskId && members.length > 1 && (
          <div className="flex flex-col gap-1.5 text-xs">
            <button type="button" className="self-start font-medium text-accent underline-offset-2 hover:underline"
              onClick={() => setShowCo((v) => !v)}>
              공동 담당 추가 {showCo ? '▲' : '▼'}
            </button>
            {showCo && (
              <div className="flex flex-wrap gap-x-3 gap-y-1.5 rounded-ctl border border-line bg-sunken p-2.5">
                {members.filter((m) => m.id !== assigneeId).map((m) => (
                  <label key={m.id} className="flex cursor-pointer items-center gap-1.5">
                    <input type="checkbox" checked={coAssignees.includes(m.id)}
                      onChange={() => setCoAssignees((prev) =>
                        prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id])} />
                    {m.name}
                  </label>
                ))}
              </div>
            )}
            {coAssignees.length > 0 && (
              <p className="text-ink-faint">
                저장 시 담당자 {coAssignees.length + (assigneeId ? 1 : 0)}명에게 공수를 균등 분할한 하위 TASK로 나뉩니다.
              </p>
            )}
          </div>
        )}
        {isParent && view ? (
          <div className="rounded-ctl border border-line bg-sunken p-2.5 text-ink-soft">
            하위 TASK에서 자동 계산(롤업): {view.startDate} ~ {view.endDate} · 총 {fmtH(view.estimatedHours)} · 진행률 {view.progress}%
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="field-label">시작일</span>
                <input type="date" className="field" value={startDate} onChange={(e) => changeStartDate(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="field-label">마감일</span>
                <input type="date" className="field" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </label>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-ink-faint">
              기간 프리셋:
              <button type="button" className="chip px-2" onClick={() => setRange(defaultDate, defaultDate)}>오늘</button>
              <button type="button" className="chip px-2" onClick={presetThisWeek}>이번 주</button>
              <button type="button" className="chip px-2" onClick={presetNextWeek}>다음 주</button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="field-label" htmlFor="task-est-hours">예상 공수 (h, {settings.hourUnit} 단위)</label>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label="공수 감소"
                    className="btn btn-ghost px-2.5"
                    onClick={() => nudgeHours(-1)}>−</button>
                  <input
                    id="task-est-hours"
                    type="number" step={settings.hourUnit} min={settings.hourUnit}
                    className="field w-full text-center" value={estimatedHours}
                    onChange={(e) => setEstimatedHours(Number(e.target.value))}
                  />
                  <button type="button" aria-label="공수 증가"
                    className="btn btn-ghost px-2.5"
                    onClick={() => nudgeHours(1)}>＋</button>
                </div>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="field-label">진행률 (%){checklist.length > 0 && ' — 체크리스트로 자동 계산'}</span>
                <input
                  type="number" min={0} max={100} disabled={checklist.length > 0}
                  className="field" value={progress}
                  onChange={(e) => setProgress(Number(e.target.value))}
                />
              </label>
            </div>
            <div className="flex flex-col gap-2 rounded-ctl border border-line bg-sunken/60 p-3">
              <span className="field-label">완료 조건 체크리스트</span>
              {checklist.map((c) => (
                <div key={c.id} className="flex items-center gap-2">
                  <input
                    type="checkbox" checked={c.done}
                    onChange={() => setChecklist(checklist.map((x) => x.id === c.id ? { ...x, done: !x.done } : x))}
                  />
                  <span className={`flex-1 ${c.done ? 'text-ink-faint line-through' : ''}`}>{c.text}</span>
                  <button className="btn-quiet rounded px-1.5 text-xs hover:text-risk-text" onClick={() => setChecklist(checklist.filter((x) => x.id !== c.id))}>삭제</button>
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  className="field flex-1" placeholder="체크 항목 추가"
                  value={newItem} onChange={(e) => setNewItem(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newItem.trim()) {
                      setChecklist([...checklist, { id: crypto.randomUUID(), text: newItem.trim(), done: false }])
                      setNewItem('')
                    }
                  }}
                />
                <button
                  className="btn btn-ghost"
                  onClick={() => {
                    if (!newItem.trim()) return
                    setChecklist([...checklist, { id: crypto.randomUUID(), text: newItem.trim(), done: false }])
                    setNewItem('')
                  }}
                >추가</button>
              </div>
            </div>
          </>
        )}
        {editing && !editing.parentTaskId && !isParent && (
          <div className="flex flex-wrap items-center gap-2 rounded-ctl border border-line bg-sunken p-2.5 text-xs">
            <span className="font-semibold">구간으로 나누기</span>
            <label className="flex items-center gap-1.5">
              구간 수
              <select className="field px-1.5 py-0.5" value={splitN}
                onChange={(e) => setSplitN(Number(e.target.value))}>
                {[2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <button type="button" className="btn btn-ghost px-2 py-0.5"
              onClick={() => {
                const r = store.splitTask(editing.id, splitN)
                if (!r.ok) setError(r.error)
              }}>구간 나누기</button>
            <span className="text-ink-faint">기간·공수를 영업일 기준으로 나눠 하위 구간을 만듭니다. 체크리스트는 마지막 구간으로 이동합니다.</span>
          </div>
        )}
        {editing && !editing.parentTaskId && (
          <div className="flex flex-col gap-2 rounded-ctl border border-line p-3">
            <div className="flex items-center justify-between">
              <span className="field-label">하위 TASK ({children.length})</span>
              <button
                className="btn btn-ghost px-2 py-0.5 text-xs"
                onClick={() => onSwitch({ mode: 'create', parentTaskId: editing.id })}
              >+ 하위 TASK</button>
            </div>
            {children.map((c) => (
              <div key={c.id} className="flex items-center gap-2">
                <Badge>{fmtH(c.estimatedHours)}</Badge>
                <span className="flex-1 truncate">{c.title}</span>
                <button
                  className="btn btn-ghost px-2 py-0.5 text-xs"
                  onClick={() => onSwitch({ mode: 'edit', taskId: c.id })}
                >편집</button>
              </div>
            ))}
          </div>
        )}
        {error && <p className="font-medium text-risk-text">{error}</p>}
        <div className="flex items-center justify-between border-t border-line pt-3">
          <div className="flex gap-2">
            {editing && (
              <button className="btn btn-danger" onClick={remove}>삭제</button>
            )}
            {editing && !isParent && (
              <button className="btn btn-ghost" onClick={duplicate}>복제</button>
            )}
          </div>
          <div className="flex gap-2">
            <button className="btn btn-ghost" onClick={onClose}>취소</button>
            <button className="btn btn-primary" onClick={save} title="Ctrl+Enter">저장</button>
          </div>
        </div>
        <p className="text-right text-[11px] text-ink-faint">Ctrl/⌘+Enter 저장 · Esc 닫기</p>
      </div>
    </Modal>
  )
}

export function TaskModal(props: {
  state: TaskModalState
  onClose: () => void
  onSwitch: (next: TaskModalState) => void
  onSaved?: (id: ID) => void
}) {
  const key = props.state.mode === 'edit'
    ? `edit:${props.state.taskId}`
    : `create:${props.state.parentTaskId ?? 'root'}:${props.state.prefill ? 'p' : ''}`
  return <TaskModalInner key={key} {...props} />
}

export function CompleteDialog({ taskId, onClose }: { taskId: ID; onClose: () => void }) {
  const store = useAppStore()
  const task = store.data.tasks.find((t) => t.id === taskId)
  const [actualHours, setActualHours] = useState(task?.estimatedHours ?? 1)
  const [refineStep, setRefineStep] = useState(false)
  if (!task) return null

  const complete = () => {
    const { canRefineTemplate } = store.completeTask(taskId, actualHours)
    if (canRefineTemplate) setRefineStep(true)
    else onClose()
  }

  return (
    <Modal title={refineStep ? '템플릿 갱신' : '완료 처리'} onClose={onClose}>
      {refineStep ? (
        <div className="flex flex-col gap-3.5 text-sm">
          <p className="leading-6">
            {CYCLE_LABEL[task.cycleType]} 반복 업무입니다. 이번 회차의 실제 공수·체크리스트·필요사항으로
            템플릿을 갱신할까요? 다음 주기 생성에 반영됩니다.
          </p>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button className="btn btn-ghost" onClick={onClose}>건너뛰기</button>
            <button
              className="btn btn-primary"
              onClick={() => { store.refineTemplateFrom(taskId); onClose() }}
            >갱신하기</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5 text-sm">
          <p className="font-semibold">{task.title}</p>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">실제 투입 공수 (h) — 예상 {fmtH(task.estimatedHours)}</span>
            <input
              type="number" step={0.5} min={0} className="field"
              value={actualHours} onChange={(e) => setActualHours(Number(e.target.value))}
            />
          </label>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button className="btn btn-ghost" onClick={onClose}>취소</button>
            <button className="btn btn-success" onClick={complete}>완료 처리</button>
          </div>
        </div>
      )}
    </Modal>
  )
}
