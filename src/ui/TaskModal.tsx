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
      const result = store.createTask({ ...(input as TaskInput), parentTaskId })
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
        className="flex flex-col gap-3 text-sm"
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') save()
        }}
      >
        {!editing && !parentTaskId && templates.length > 0 && (
          <label className="flex items-center gap-2 rounded bg-blue-50 px-2 py-1.5 text-xs text-blue-800">
            템플릿에서 불러오기
            <select
              className="flex-1 rounded border bg-white px-2 py-1 text-sm text-gray-900"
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
        <label className="flex flex-col gap-1">
          제목
          <input
            autoFocus
            className={`rounded border px-2 py-1 ${error && !title.trim() ? 'border-red-500' : ''}`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          상세 내용
          <textarea className="rounded border px-2 py-1" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          필요 사항 (착수·완료 전 필요한 권한·데이터·선행 작업)
          <textarea className="rounded border px-2 py-1" rows={2} value={prerequisites} onChange={(e) => setPrerequisites(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          {!parentTaskId && (
            <label className="flex flex-col gap-1">
              업무 주기
              <select className="rounded border px-2 py-1" value={cycleType} onChange={(e) => setCycleType(e.target.value as CycleType)}>
                {enabledCycles.map((c) => (
                  <option key={c} value={c}>{CYCLE_NAME[c]}</option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1">
            담당자{parentTaskId ? ' (필수)' : isParent ? ' (대표 책임자)' : ''}
            <select className="rounded border px-2 py-1" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
              <option value="">미배정</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </label>
        </div>
        {isParent && view ? (
          <div className="rounded bg-gray-50 p-2 text-gray-600">
            하위 TASK에서 자동 계산(롤업): {view.startDate} ~ {view.endDate} · 총 {fmtH(view.estimatedHours)} · 진행률 {view.progress}%
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                시작일
                <input type="date" className="rounded border px-2 py-1" value={startDate} onChange={(e) => changeStartDate(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1">
                마감일
                <input type="date" className="rounded border px-2 py-1" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </label>
            </div>
            <div className="flex items-center gap-1 text-xs text-gray-500">
              기간 프리셋:
              <button type="button" className="rounded border px-1.5 py-0.5 hover:bg-gray-100"
                onClick={() => setRange(defaultDate, defaultDate)}>오늘</button>
              <button type="button" className="rounded border px-1.5 py-0.5 hover:bg-gray-100"
                onClick={presetThisWeek}>이번 주</button>
              <button type="button" className="rounded border px-1.5 py-0.5 hover:bg-gray-100"
                onClick={presetNextWeek}>다음 주</button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="task-est-hours">예상 공수 (h, {settings.hourUnit} 단위)</label>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label="공수 감소"
                    className="rounded border px-2 py-1 hover:bg-gray-100"
                    onClick={() => nudgeHours(-1)}>−</button>
                  <input
                    id="task-est-hours"
                    type="number" step={settings.hourUnit} min={settings.hourUnit}
                    className="w-full rounded border px-2 py-1" value={estimatedHours}
                    onChange={(e) => setEstimatedHours(Number(e.target.value))}
                  />
                  <button type="button" aria-label="공수 증가"
                    className="rounded border px-2 py-1 hover:bg-gray-100"
                    onClick={() => nudgeHours(1)}>＋</button>
                </div>
              </div>
              <label className="flex flex-col gap-1">
                진행률 (%){checklist.length > 0 && ' — 체크리스트로 자동 계산'}
                <input
                  type="number" min={0} max={100} disabled={checklist.length > 0}
                  className="rounded border px-2 py-1 disabled:bg-gray-100" value={progress}
                  onChange={(e) => setProgress(Number(e.target.value))}
                />
              </label>
            </div>
            <div className="flex flex-col gap-1">
              <span>완료 조건 체크리스트</span>
              {checklist.map((c) => (
                <div key={c.id} className="flex items-center gap-2">
                  <input
                    type="checkbox" checked={c.done}
                    onChange={() => setChecklist(checklist.map((x) => x.id === c.id ? { ...x, done: !x.done } : x))}
                  />
                  <span className="flex-1">{c.text}</span>
                  <button className="text-gray-400 hover:text-red-500" onClick={() => setChecklist(checklist.filter((x) => x.id !== c.id))}>삭제</button>
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  className="flex-1 rounded border px-2 py-1" placeholder="체크 항목 추가"
                  value={newItem} onChange={(e) => setNewItem(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newItem.trim()) {
                      setChecklist([...checklist, { id: crypto.randomUUID(), text: newItem.trim(), done: false }])
                      setNewItem('')
                    }
                  }}
                />
                <button
                  className="rounded border px-2 py-1 hover:bg-gray-100"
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
        {editing && !editing.parentTaskId && (
          <div className="flex flex-col gap-1 rounded border p-2">
            <div className="flex items-center justify-between">
              <span className="font-medium">하위 TASK ({children.length})</span>
              <button
                className="rounded border px-2 py-0.5 text-xs hover:bg-gray-100"
                onClick={() => onSwitch({ mode: 'create', parentTaskId: editing.id })}
              >+ 하위 TASK</button>
            </div>
            {children.map((c) => (
              <div key={c.id} className="flex items-center gap-2">
                <Badge>{fmtH(c.estimatedHours)}</Badge>
                <span className="flex-1 truncate">{c.title}</span>
                <button
                  className="rounded border px-2 py-0.5 text-xs hover:bg-gray-100"
                  onClick={() => onSwitch({ mode: 'edit', taskId: c.id })}
                >편집</button>
              </div>
            ))}
          </div>
        )}
        {error && <p className="text-red-600">{error}</p>}
        <div className="flex items-center justify-between">
          <div className="flex gap-2">
            {editing && (
              <button className="rounded border border-red-300 px-3 py-1 text-red-600 hover:bg-red-50" onClick={remove}>삭제</button>
            )}
            {editing && !isParent && (
              <button className="rounded border px-3 py-1 hover:bg-gray-100" onClick={duplicate}>복제</button>
            )}
          </div>
          <div className="flex gap-2">
            <button className="rounded border px-3 py-1 hover:bg-gray-100" onClick={onClose}>취소</button>
            <button className="rounded bg-blue-600 px-3 py-1 text-white hover:bg-blue-700" onClick={save} title="Ctrl+Enter">저장</button>
          </div>
        </div>
        <p className="text-right text-[11px] text-gray-400">Ctrl/⌘+Enter 저장 · Esc 닫기</p>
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
        <div className="flex flex-col gap-3 text-sm">
          <p>
            {CYCLE_LABEL[task.cycleType]} 반복 업무입니다. 이번 회차의 실제 공수·체크리스트·필요사항으로
            템플릿을 갱신할까요? 다음 주기 생성에 반영됩니다.
          </p>
          <div className="flex justify-end gap-2">
            <button className="rounded border px-3 py-1 hover:bg-gray-100" onClick={onClose}>건너뛰기</button>
            <button
              className="rounded bg-blue-600 px-3 py-1 text-white hover:bg-blue-700"
              onClick={() => { store.refineTemplateFrom(taskId); onClose() }}
            >갱신하기</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <p className="font-medium">{task.title}</p>
          <label className="flex flex-col gap-1">
            실제 투입 공수 (h) — 예상 {fmtH(task.estimatedHours)}
            <input
              type="number" step={0.5} min={0} className="rounded border px-2 py-1"
              value={actualHours} onChange={(e) => setActualHours(Number(e.target.value))}
            />
          </label>
          <div className="flex justify-end gap-2">
            <button className="rounded border px-3 py-1 hover:bg-gray-100" onClick={onClose}>취소</button>
            <button className="rounded bg-green-600 px-3 py-1 text-white hover:bg-green-700" onClick={complete}>완료 처리</button>
          </div>
        </div>
      )}
    </Modal>
  )
}
