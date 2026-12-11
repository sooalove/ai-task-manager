import { useMemo, useRef, useState } from 'react'
import { addDays, addMonths } from 'date-fns'
import type { ChecklistItem, CycleType, ID, RecurrenceRule } from '../types'
import { CYCLE_TYPES } from '../types'
import { countWorkingDays, nextWorkingDayOnOrAfter, toDate, toISO, weekDatesOf, weekendAdjustedAnchor } from '../domain/dates'
import { buildTaskViews } from '../domain/progress'
import { divideHours } from '../domain/effort'
import { isSeriesLast, MAX_OCCURRENCES, NO_END_HORIZON_MONTHS, RECUR_UNIT_LABEL, seriesEndNote, seriesOccurrences } from '../domain/recurrence'
import { partData, useAppStore, type ChildRowInput, type CompleteOutcome, type TaskInput } from '../store/useAppStore'
import { Badge } from './components/Badge'
import { Modal } from './components/Modal'
import { Markdown } from './markdown/Markdown'
import { fmtH, todayISO } from './format'

export type TaskModalState =
  | { mode: 'create'; parentTaskId?: ID; prefill?: Partial<TaskInput> }
  | { mode: 'edit'; taskId: ID }

const CYCLE_NAME: Record<CycleType, string> = {
  SINGLE: '단일', DAILY: '일별', WEEKLY: '주별', MONTHLY: '월별',
  QUARTERLY: '분기별', SEMI_ANNUAL: '반기별', ANNUAL: '년별', ONGOING: '상시',
}

type ChildRow = ChildRowInput & { key: string }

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
  const isComposeMode = !editing && !parentTaskId // 최상위 신규 등록 (상위+하위 일괄 입력 가능)
  const view = useMemo(
    () => (editing ? buildTaskViews(tasks).find((v) => v.task.id === editing.id) : undefined),
    [editing, tasks],
  )

  const [title, setTitle] = useState(editing?.title ?? prefill?.title ?? '')
  const [description, setDescription] = useState(editing?.description ?? prefill?.description ?? '')
  // 상세 내용은 마크다운 — 기존 TASK에 내용이 있으면 서식(미리보기)부터 보여준다 (노션처럼 읽기 우선)
  const [descView, setDescView] = useState<'write' | 'preview'>(
    editing?.description?.trim() ? 'preview' : 'write',
  )
  const [prerequisites, setPrerequisites] = useState(editing?.prerequisites ?? prefill?.prerequisites ?? '')
  const [cycleType, setCycleType] = useState<CycleType>(
    editing?.cycleType ?? prefill?.cycleType ?? parentTask?.cycleType ?? 'SINGLE',
  )
  // 편집·하위 등록용 단일 담당자 (스마트 기본값: 하위는 부모 담당자)
  const [assigneeId, setAssigneeId] = useState(
    editing ? (editing.assigneeId ?? '')
      : prefill ? (prefill.assigneeId ?? '') // 복제: 원본의 미배정 상태 보존
        : (parentTask?.assigneeId ?? store.data.loggedInMemberId ?? store.data.currentMemberId ?? ''),
  )
  // 최상위 신규 등록용 멀티 담당자 (여러 명 선택 시 공수 분할)
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>(() => {
    if (!isComposeMode) return []
    if (prefill) return prefill.assigneeId ? [prefill.assigneeId] : []
    const me = store.data.loggedInMemberId ?? store.data.currentMemberId
    return me ? [me] : []
  })
  // 기본 날짜: 오늘이 비영업일(주말·공휴일)이면 다음 영업일
  const defaultDate = nextWorkingDayOnOrAfter(todayISO(), settings)
  const [startDate, setStartDate] = useState(editing?.startDate ?? prefill?.startDate ?? defaultDate)
  const [endDate, setEndDate] = useState(editing?.endDate ?? prefill?.endDate ?? defaultDate)
  const [estimatedHours, setEstimatedHours] = useState(editing?.estimatedHours ?? prefill?.estimatedHours ?? 1)
  const [progress, setProgress] = useState(editing?.progress ?? prefill?.progress ?? 0)
  const [checklist, setChecklist] = useState<ChecklistItem[]>(editing?.checklist ?? prefill?.checklist ?? [])
  const [newItem, setNewItem] = useState('')
  // 하위 행별 '체크 항목 추가' 입력값 (행 key → 입력 중 텍스트)
  const [childNewItem, setChildNewItem] = useState<Record<string, string>>({})
  const [tplNote, setTplNote] = useState<string | null>(null)
  const [splitN, setSplitN] = useState(2)
  const [customValues, setCustomValues] = useState<Record<string, string>>(
    editing?.customFields ?? prefill?.customFields ?? {},
  )
  // 상위+하위 일괄 입력용 하위 행
  const [childRows, setChildRows] = useState<ChildRow[]>([])
  // 반복 시리즈 삭제 범위 (구글 캘린더식)
  const [seriesDeleteOpen, setSeriesDeleteOpen] = useState(false)
  const [seriesScope, setSeriesScope] = useState<'ONE' | 'FOLLOWING' | 'ALL'>('ONE')
  // 반복 설정 (구글 캘린더식) — 신규 최상위 + 주기 업무에서만
  const [repeatOn, setRepeatOn] = useState(false)
  const [repeatInterval, setRepeatInterval] = useState(1)
  const [repeatWeekdays, setRepeatWeekdays] = useState<number[]>([])
  const [repeatEndType, setRepeatEndType] = useState<'NONE' | 'UNTIL' | 'COUNT'>('NONE')
  const [repeatUntil, setRepeatUntil] = useState('')
  const [repeatCount, setRepeatCount] = useState(10)
  const [error, setError] = useState<string | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)

  // 오류는 모달 아래쪽에 뜨는데 문제 필드는 위에 있다 — 해당 필드로 스크롤·포커스시킨다
  const fail = (msg: string, focus?: 'title') => {
    setError(msg)
    if (focus === 'title' && titleRef.current) {
      titleRef.current.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      titleRef.current.focus()
    }
  }

  const hasChildRows = isComposeMode && childRows.length > 0
  const multiAssigned = isComposeMode && selectedAssignees.length >= 2
  const enabledCycles = CYCLE_TYPES.filter((c) => settings.enabledCycleTypes.includes(c))

  const cycleRepeatable = cycleType !== 'SINGLE' && cycleType !== 'ONGOING'
  const canRepeat = isComposeMode && !hasChildRows && !multiAssigned && cycleRepeatable
  const repeatActive = repeatOn && canRepeat
  const repeatRule: RecurrenceRule = {
    interval: repeatInterval,
    weekdays: cycleType === 'WEEKLY' && repeatWeekdays.length > 0 ? repeatWeekdays : undefined,
    end: repeatEndType === 'UNTIL'
      ? { type: 'UNTIL', date: repeatUntil }
      : repeatEndType === 'COUNT'
        ? { type: 'COUNT', count: repeatCount }
        : { type: 'NONE' },
  }
  const repeatPreview = useMemo(() => {
    if (!repeatActive) return null
    if (repeatEndType === 'UNTIL' && !repeatUntil) return { error: '반복 종료 날짜를 선택하세요.' }
    const occ = seriesOccurrences(cycleType, repeatRule, startDate, endDate, settings)
    if (occ.length === 0) return { error: '생성할 회차가 없습니다. 반복 설정을 확인하세요.' }
    return { occ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repeatActive, cycleType, repeatInterval, repeatWeekdays, repeatEndType, repeatUntil, repeatCount, startDate, endDate, settings])

  const toggleRepeat = (on: boolean) => {
    setRepeatOn(on)
    if (on && cycleType === 'WEEKLY' && repeatWeekdays.length === 0) {
      setRepeatWeekdays([toDate(startDate).getDay()]) // 기본: 시작일의 요일
    }
  }
  const toggleRepeatWeekday = (d: number) =>
    setRepeatWeekdays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()))
  const pickRepeatEnd = (t: 'NONE' | 'UNTIL' | 'COUNT') => {
    setRepeatEndType(t)
    if (t === 'UNTIL' && !repeatUntil) setRepeatUntil(toISO(addMonths(toDate(startDate), 3)))
  }

  // 멀티 담당 분할 미리보기 — 실제 배분 규칙(0.5h 단위)과 같은 계산을 쓴다
  const splitShares = multiAssigned && estimatedHours >= selectedAssignees.length * settings.hourUnit
    ? divideHours(estimatedHours, selectedAssignees.length, settings.hourUnit)
    : null

  // 커스텀 속성 — 구분 기준(isHeader)은 제목보다 먼저 입력받는다
  const headerFieldDefs = (settings.customFields ?? []).filter((f) => f.isHeader)
  const normalFields = (settings.customFields ?? []).filter((f) => !f.isHeader)
  const fieldSelect = (f: (typeof headerFieldDefs)[number], autoFocus = false) => (
    <label key={f.id} className="flex flex-col gap-1.5">
      <span className="field-label">{f.name}{f.isHeader ? ' (구분 기준)' : ''}</span>
      <select autoFocus={autoFocus} className="field" value={customValues[f.id] ?? ''}
        onChange={(e) => setCustomValues((prev) => ({ ...prev, [f.id]: e.target.value }))}>
        <option value="">미지정</option>
        {f.options.map((o) => (
          <option key={o.id} value={o.id}>{o.label}</option>
        ))}
      </select>
    </label>
  )

  const toggleAssignee = (id: string) =>
    setSelectedAssignees((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
      if (next.length >= 2) {
        setChildRows([]) // 멀티 담당과 하위 구성은 상호배타
        setRepeatOn(false) // 반복 설정과도 상호배타
      }
      return next
    })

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
    if (tpl.defaultAssigneeId) {
      setAssigneeId(tpl.defaultAssigneeId)
      setSelectedAssignees([tpl.defaultAssigneeId])
    }
    // 템플릿에 하위 TASK가 있으면 하위 행까지 그대로 불러온다 (상위만 들어오던 문제)
    if (tpl.children.length > 0 && isComposeMode) {
      setRepeatOn(false) // 하위 구성과 반복 설정은 상호배타
      setSelectedAssignees([]) // 담당은 하위에서 정한다
      setChildRows(tpl.children.map((c) => ({
        key: crypto.randomUUID(),
        title: c.title,
        assigneeIds: [c.defaultAssigneeId ?? tpl.defaultAssigneeId ?? ''].filter(Boolean),
        startDate: '',
        endDate: '',
        estimatedHours: c.estimatedHours,
        checklist: c.checklist.map((i) => ({ id: crypto.randomUUID(), text: i.text, done: false })),
      })))
    } else {
      setChildRows([])
    }
  }

  const addChildRow = () => {
    setRepeatOn(false) // 하위 구성과 반복 설정은 상호배타
    setChildRows((rows) => [...rows, {
      key: crypto.randomUUID(),
      title: '',
      assigneeIds: [store.data.loggedInMemberId ?? store.data.currentMemberId ?? ''].filter(Boolean),
      startDate,
      endDate,
      estimatedHours: 1,
      checklist: [],
    }])
  }
  const updateChildRow = (key: string, patch: Partial<ChildRow>) =>
    setChildRows((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const removeChildRow = (key: string) =>
    setChildRows((rows) => rows.filter((r) => r.key !== key))

  const addChildCheck = (key: string) => {
    const text = (childNewItem[key] ?? '').trim()
    if (!text) return
    setChildRows((rows) => rows.map((r) => (r.key === key
      ? { ...r, checklist: [...(r.checklist ?? []), { id: crypto.randomUUID(), text, done: false }] }
      : r)))
    setChildNewItem((prev) => ({ ...prev, [key]: '' }))
  }
  const removeChildCheck = (key: string, itemId: string) =>
    setChildRows((rows) => rows.map((r) => (r.key === key
      ? { ...r, checklist: (r.checklist ?? []).filter((c) => c.id !== itemId) }
      : r)))

  const save = () => {
    if (!isParent && !hasChildRows && countWorkingDays(startDate, endDate, settings) === 0) {
      if (!window.confirm('기간 내 영업일이 0일입니다. 부하는 시작일 하루에 집중 배분됩니다. 저장할까요?')) return
    }
    const input: Partial<TaskInput> = {
      title, description: description || undefined, prerequisites: prerequisites || undefined,
      cycleType, assigneeId: assigneeId || undefined,
      startDate, endDate, estimatedHours, progress, checklist,
      customFields: Object.fromEntries(Object.entries(customValues).filter(([, v]) => v)),
    }
    if (editing) {
      const result = store.updateTask(editing.id, input)
      if (!result.ok) {
        fail(result.error, result.error.includes('제목') ? 'title' : undefined)
        return
      }
      onSaved?.(editing.id)
    } else if (!isComposeMode) {
      // 하위 TASK 단건 등록
      const result = store.createTask({ ...(input as TaskInput), parentTaskId })
      if (!result.ok) {
        fail(result.error, result.error.includes('제목') ? 'title' : undefined)
        return
      }
      onSaved?.(result.id)
    } else if (repeatActive) {
      // 반복 설정: 규칙에 따라 회차 TASK 일괄 생성
      if (repeatPreview?.error) {
        fail(repeatPreview.error)
        return
      }
      const result = store.createRecurringTasks(
        { ...(input as TaskInput), assigneeId: selectedAssignees[0], progress: 0, parentTaskId: undefined },
        repeatRule,
      )
      if (!result.ok) {
        fail(result.error, result.error.includes('제목') ? 'title' : undefined)
        return
      }
      onSaved?.(result.id)
    } else if (hasChildRows) {
      // 상위+하위 일괄 등록
      const result = store.createTaskWithChildren(
        {
          ...(input as TaskInput),
          assigneeId: undefined,
          estimatedHours: settings.hourUnit, // 하위 합계로 롤업되므로 자리값
          progress: 0,
          checklist: [],
          parentTaskId: undefined,
        },
        childRows.map(({ key: _key, ...row }) => row),
      )
      if (!result.ok) {
        fail(result.error, result.error.includes('제목') ? 'title' : undefined)
        return
      }
      onSaved?.(result.id)
    } else {
      // 단일/멀티 담당 등록 (2명 이상이면 공수 균등 분할)
      const result = selectedAssignees.length >= 2
        ? store.createTaskForAssignees({ ...(input as TaskInput), parentTaskId: undefined }, selectedAssignees)
        : store.createTask({ ...(input as TaskInput), assigneeId: selectedAssignees[0], parentTaskId: undefined })
      if (!result.ok) {
        fail(result.error, result.error.includes('제목') ? 'title' : undefined)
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
    if (editing.seriesId) {
      // 반복 일정: 삭제 범위를 먼저 결정받는다
      setSeriesScope('ONE')
      setSeriesDeleteOpen(true)
      return
    }
    const msg = isParent
      ? '이 TASK와 하위 TASK가 모두 삭제됩니다. 계속할까요?'
      : '이 TASK를 삭제할까요?'
    if (window.confirm(msg)) {
      store.deleteTask(editing.id)
      onClose()
    }
  }

  const confirmSeriesDelete = () => {
    if (!editing) return
    store.deleteSeriesTasks(editing.id, seriesScope)
    onClose()
  }

  const modalTitle = editing
    ? isParent ? '상위 TASK 편집' : editing.parentTaskId ? '하위 TASK 편집' : 'TASK 편집'
    : parentTaskId ? '하위 TASK 등록' : '새 TASK 등록'

  return (
    <Modal title={modalTitle} onClose={onClose}>
      <div
        className="flex flex-col gap-3.5 text-sm"
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') save()
        }}
      >
        {isComposeMode && templates.length > 0 && (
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
        {isComposeMode && (
          <p className="field-label text-accent">① 상위 TASK 정보</p>
        )}
        {editing?.seriesId && (
          <div className="rounded-ctl border border-line bg-sunken px-3 py-2 text-xs text-ink-soft">
            🔁 반복 일정의 한 회차입니다.
            {isSeriesLast(editing, tasks) && (
              <b className="ml-1 text-risk-text">마지막 회차 — {seriesEndNote(editing.recurrence)} 이후 반복이 더 필요하면 새 반복 일정으로 연장하세요.</b>
            )}
          </div>
        )}
        {headerFieldDefs.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            {headerFieldDefs.map((f, i) => fieldSelect(f, i === 0))}
          </div>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="field-label">제목</span>
          <input
            ref={titleRef}
            aria-label="제목"
            autoFocus={headerFieldDefs.length === 0}
            className={`field ${error && !title.trim() ? 'border-risk' : ''}`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="field-label">
              상세 내용 <span className="font-normal text-ink-faint">· 마크다운 지원</span>
            </span>
            <div className="flex gap-0.5 rounded-full bg-sunken p-0.5 text-[11px]">
              {([['write', '작성'], ['preview', '미리보기']] as const).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setDescView(k)}
                  className={`rounded-full px-2 py-0.5 transition-colors ${
                    descView === k ? 'bg-surface font-semibold shadow-card' : 'text-ink-soft hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {descView === 'write' ? (
            <textarea
              aria-label="상세 내용"
              className="field font-[inherit]"
              rows={4}
              placeholder={'마크다운으로 적을 수 있습니다 — # 제목, - 목록, - [ ] 체크, **굵게**, `코드`, [링크](https://…)'}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          ) : (
            <div className="min-h-16 rounded-ctl border border-line bg-surface px-3 py-2">
              {description.trim()
                ? <Markdown text={description} />
                : <p className="text-sm text-ink-faint">내용이 없습니다. ‘작성’ 탭에서 입력하세요.</p>}
            </div>
          )}
        </div>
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
          {!isComposeMode && (
            <label className="flex flex-col gap-1.5">
              <span className="field-label">담당자{parentTaskId ? ' (필수)' : isParent ? ' (대표 책임자)' : ''}</span>
              <select className="field" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                <option value="">미배정</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        {canRepeat && (
          <div className="flex flex-col gap-2 rounded-ctl border border-line bg-sunken p-2.5">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={repeatOn} onChange={(e) => toggleRepeat(e.target.checked)} />
              반복 설정 — 규칙에 따라 TASK를 미리 생성합니다
            </label>
            {repeatOn && (
              <>
                <div className="flex items-center gap-2 text-sm">
                  <span className="field-label w-16 shrink-0">반복 주기</span>
                  <span>매</span>
                  <input type="number" min={1} max={99} aria-label="반복 간격"
                    className="field w-16 py-1 text-right" value={repeatInterval}
                    onChange={(e) => setRepeatInterval(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
                  <span>{RECUR_UNIT_LABEL[cycleType]}</span>
                </div>
                {cycleType === 'WEEKLY' && (
                  <div className="flex items-center gap-2 text-sm">
                    <span className="field-label w-16 shrink-0">반복 요일</span>
                    <div className="flex gap-1">
                      {['일', '월', '화', '수', '목', '금', '토'].map((nm, d) => (
                        <button key={d} type="button" aria-label={`반복 요일 ${nm}`}
                          className={`chip px-2 ${repeatWeekdays.includes(d) ? 'chip-on' : ''}`}
                          onClick={() => toggleRepeatWeekday(d)}>{nm}</button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex flex-col gap-1.5 text-sm">
                  <span className="field-label">종료</span>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="radio" name="repeat-end" checked={repeatEndType === 'NONE'}
                      onChange={() => pickRepeatEnd('NONE')} />
                    없음 <span className="text-xs text-ink-faint">({'' + NO_END_HORIZON_MONTHS}개월치 먼저 생성)</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="radio" name="repeat-end" checked={repeatEndType === 'UNTIL'}
                      onChange={() => pickRepeatEnd('UNTIL')} />
                    날짜:
                    <input type="date" aria-label="반복 종료 날짜" className="field w-[150px] py-1"
                      disabled={repeatEndType !== 'UNTIL'} value={repeatUntil}
                      onChange={(e) => setRepeatUntil(e.target.value)} />
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="radio" name="repeat-end" checked={repeatEndType === 'COUNT'}
                      onChange={() => pickRepeatEnd('COUNT')} />
                    다음
                    <input type="number" min={1} max={MAX_OCCURRENCES} aria-label="반복 횟수"
                      className="field w-16 py-1 text-right" disabled={repeatEndType !== 'COUNT'}
                      value={repeatCount}
                      onChange={(e) => setRepeatCount(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
                    회 반복
                  </label>
                </div>
                {repeatPreview?.error && <p className="text-xs font-medium text-risk-text">{repeatPreview.error}</p>}
                {repeatPreview?.occ && (
                  <p className="text-xs text-ink-faint">
                    총 <b className="text-ink">{repeatPreview.occ.length}개</b> TASK 생성 · 첫 회 {repeatPreview.occ[0].start} ~ 마지막 회 {repeatPreview.occ[repeatPreview.occ.length - 1].start} 시작
                    {repeatPreview.occ.length >= MAX_OCCURRENCES ? ` (최대 ${MAX_OCCURRENCES}회 제한)` : ''}
                  </p>
                )}
              </>
            )}
          </div>
        )}
        {normalFields.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            {normalFields.map((f) => fieldSelect(f))}
          </div>
        )}
        {isComposeMode && !hasChildRows && (
          <div className="flex flex-col gap-1.5">
            <span className="field-label">담당자 — 2명 이상 선택 시 담당자별 단독 TASK로 분할 생성 (하위 구성 불가)</span>
            <div className="flex flex-wrap gap-x-3 gap-y-1.5 rounded-ctl border border-line bg-sunken p-2.5">
              {members.map((m) => (
                <label key={m.id} className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={selectedAssignees.includes(m.id)}
                    onChange={() => toggleAssignee(m.id)}
                  />
                  {m.name}
                </label>
              ))}
            </div>
            {selectedAssignees.length === 0 && (
              <p className="text-xs text-ink-faint">선택하지 않으면 미배정으로 저장됩니다.</p>
            )}
            {selectedAssignees.length >= 2 && (
              splitShares
                ? (
                  <p className="text-xs text-ink-faint">
                    저장 시 {selectedAssignees.length}명에게 {splitShares.map((h) => fmtH(h)).join(' / ')}로 분할됩니다.
                  </p>
                ) : (
                  <p className="text-xs font-medium text-risk-text">
                    공수가 부족해 분할할 수 없습니다. 최소 {fmtH(selectedAssignees.length * settings.hourUnit)}
                    ({selectedAssignees.length}명 × {fmtH(settings.hourUnit)}) 이상으로 올려주세요.
                  </p>
                )
            )}
          </div>
        )}
        {hasChildRows ? (
          <div className="flex flex-col gap-2 rounded-ctl border border-line bg-sunken p-2.5 text-ink-soft">
            <p className="m-0">일정·공수·진행률·담당자는 아래 하위 TASK에서 입력합니다. 상위 값은 하위에서 자동 계산(롤업)됩니다.</p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="field-label">기본 기간 — 하위 행에서 '일자 미지정'일 때 사용</span>
              <input type="date" aria-label="기본 시작일" className="field w-[140px] py-1"
                value={startDate} onChange={(e) => changeStartDate(e.target.value)} />
              <span>~</span>
              <input type="date" aria-label="기본 마감일" className="field w-[140px] py-1"
                value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
        ) : isParent && view ? (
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
        {isComposeMode && (
          <div className="flex flex-col gap-2 rounded-ctl border border-accent-soft p-3">
            <div className="flex items-center justify-between">
              <span className="field-label text-accent">② 하위 TASK로 구성 (선택)</span>
              <button type="button" className="btn btn-ghost px-2 py-0.5 text-xs"
                disabled={multiAssigned}
                title={multiAssigned ? '담당자를 2명 이상 선택하면 담당자별 단독 TASK로 생성됩니다.' : undefined}
                onClick={addChildRow}>
                + 하위 행 추가
              </button>
            </div>
            {multiAssigned && (
              <p className="text-[11px] text-ink-faint">
                담당자 {selectedAssignees.length}명이 선택되어 담당자별 단독 TASK로 생성됩니다. 하위 구성은 사용할 수 없습니다.
              </p>
            )}
            {childRows.length > 0 && (
              <>
                {childRows.map((row, i) => (
                  <div key={row.key} className="flex flex-col gap-1.5 rounded-ctl border border-line bg-surface p-2.5">
                    <div className="flex items-center gap-2">
                      <span className="shrink-0 text-[11px] font-semibold text-ink-faint">{i + 1}</span>
                      <input aria-label={`하위 ${i + 1} 제목`} className="field flex-1 py-1" placeholder="하위 TASK 제목"
                        value={row.title}
                        onChange={(e) => updateChildRow(row.key, { title: e.target.value })} />
                      <button type="button" aria-label={`하위 ${i + 1} 삭제`}
                        className="btn-quiet shrink-0 rounded px-1.5 text-xs hover:text-risk-text"
                        onClick={() => removeChildRow(row.key)}>✕</button>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                      <span className="text-ink-faint">담당자 (필수·복수 선택 시 분할)</span>
                      {members.map((m) => (
                        <label key={m.id} className="flex cursor-pointer items-center gap-1">
                          <input type="checkbox"
                            aria-label={`하위 ${i + 1} 담당자 ${m.name}`}
                            checked={row.assigneeIds.includes(m.id)}
                            onChange={() => updateChildRow(row.key, {
                              assigneeIds: row.assigneeIds.includes(m.id)
                                ? row.assigneeIds.filter((x) => x !== m.id)
                                : [...row.assigneeIds, m.id],
                            })} />
                          {m.name}
                        </label>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <input type="date" aria-label={`하위 ${i + 1} 시작일`} className="field w-[130px] py-1" value={row.startDate}
                        onChange={(e) => updateChildRow(row.key, { startDate: e.target.value })} />
                      <span className="text-ink-faint">~</span>
                      <input type="date" aria-label={`하위 ${i + 1} 마감일`} className="field w-[130px] py-1" value={row.endDate}
                        onChange={(e) => updateChildRow(row.key, { endDate: e.target.value })} />
                      <button type="button" className="chip px-2"
                        onClick={() => updateChildRow(row.key, { startDate: '', endDate: '' })}>일자 미지정</button>
                      <label className="ml-auto flex items-center gap-1">
                        공수
                        <input type="number" aria-label={`하위 ${i + 1} 공수`} step={settings.hourUnit} min={settings.hourUnit}
                          className="field w-[72px] py-1" value={row.estimatedHours}
                          onChange={(e) => updateChildRow(row.key, { estimatedHours: Number(e.target.value) })} />
                        h
                      </label>
                    </div>
                    {!row.startDate && !row.endDate && (
                      <p className="text-[11px] text-ink-faint">일자 미지정 — 저장 시 기본 기간({startDate} ~ {endDate})을 사용합니다. 아래 '기본 기간'에서 바꿀 수 있습니다.</p>
                    )}
                    <div className="flex flex-col gap-1.5 rounded-ctl border border-line bg-sunken/60 p-2">
                      <span className="field-label">완료 조건 체크리스트</span>
                      {(row.checklist ?? []).map((c) => (
                        <div key={c.id} className="flex items-center gap-2 text-[11px]">
                          <span aria-hidden className="text-ink-faint">☐</span>
                          <span className="flex-1">{c.text}</span>
                          <button type="button" aria-label={`하위 ${i + 1} 체크 ${c.text} 삭제`}
                            className="btn-quiet rounded px-1.5 hover:text-risk-text"
                            onClick={() => removeChildCheck(row.key, c.id)}>삭제</button>
                        </div>
                      ))}
                      <div className="flex gap-2">
                        <input
                          aria-label={`하위 ${i + 1} 체크 항목 추가`}
                          className="field flex-1 py-1 text-[11px]" placeholder="체크 항목 추가"
                          value={childNewItem[row.key] ?? ''}
                          onChange={(e) => setChildNewItem((prev) => ({ ...prev, [row.key]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault() // 폼 전체 저장으로 번지지 않게
                              addChildCheck(row.key)
                            }
                          }}
                        />
                        <button type="button" className="btn btn-ghost px-2 py-1 text-[11px]"
                          onClick={() => addChildCheck(row.key)}>추가</button>
                      </div>
                    </div>
                  </div>
                ))}
              </>
            )}
            <p className="text-[11px] text-ink-faint">
              하위 행을 추가하면 상위는 묶음(제목·주기)만 갖고, 일정·공수·담당은 하위에서 관리됩니다.
              {childRows.length === 0 && ' 추가하지 않으면 단일 TASK로 저장됩니다.'}
            </p>
          </div>
        )}
        {editing && !editing.parentTaskId && editing.status === 'DONE' && (
          <div className="flex flex-col gap-2 rounded-ctl border border-accent-soft bg-accent-soft/30 p-2.5 text-xs">
            <span className="font-semibold text-accent">업무 프로세스 템플릿에 등록</span>
            <p className="m-0 text-ink-soft">
              완료된 이 업무{isParent ? ` (하위 ${children.length}건 포함)` : ''}를 템플릿으로 남겨 다음 주기에 재사용합니다.
              {editing.templateId
                ? ' 이 업무는 기존 템플릿에서 생성됐습니다 — 등록하면 그 템플릿의 새 버전으로 반영됩니다.'
                : ''}
            </p>
            {editing.cycleType === 'SINGLE' ? (
              <p className="m-0 text-ink-faint">단일 업무는 템플릿으로 만들 수 없습니다. 주기를 지정한 뒤 다시 시도하세요.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-ghost px-2 py-1"
                  onClick={() => {
                    const r = store.saveTemplateFromTask(editing.id)
                    setTplNote(r.ok
                      ? r.created
                        ? `템플릿으로 등록했습니다 (v${r.version}).`
                        : `기존 템플릿에 반영했습니다 (v${r.version}).`
                      : r.error)
                  }}>
                  {editing.templateId ? '기존 템플릿에 반영' : '템플릿으로 등록'}
                </button>
                {editing.templateId && (
                  <button type="button" className="btn btn-ghost px-2 py-1"
                    onClick={() => {
                      const r = store.saveTemplateFromTask(editing.id, { asNew: true })
                      setTplNote(r.ok ? `새 템플릿으로 등록했습니다 (v${r.version}).` : r.error)
                    }}>새 템플릿으로 등록</button>
                )}
              </div>
            )}
            {tplNote && <p role="status" className="m-0 font-medium text-load-ok-text">✓ {tplNote}</p>}
          </div>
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
        {error && <p role="alert" className="font-medium text-risk-text">{error}</p>}
        {seriesDeleteOpen && (
          <div className="flex flex-col gap-2 rounded-ctl border border-risk/40 bg-risk-soft/40 p-3">
            <p className="m-0 font-semibold">반복 일정 삭제</p>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="radio" name="series-del" checked={seriesScope === 'ONE'}
                onChange={() => setSeriesScope('ONE')} />
              이 TASK만
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="radio" name="series-del" checked={seriesScope === 'FOLLOWING'}
                onChange={() => setSeriesScope('FOLLOWING')} />
              이 TASK 및 이후 반복 TASK
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="radio" name="series-del" checked={seriesScope === 'ALL'}
                onChange={() => setSeriesScope('ALL')} />
              모든 반복 TASK
            </label>
            <div className="flex gap-2 pt-1">
              <button className="btn btn-danger" onClick={confirmSeriesDelete}>선택 범위 삭제</button>
              <button className="btn btn-ghost" onClick={() => setSeriesDeleteOpen(false)}>취소</button>
            </div>
          </div>
        )}
        <div className="sticky bottom-0 -mx-5 -mb-4 flex items-center justify-between gap-3 border-t border-line bg-surface px-5 py-3">
          <div className="flex gap-2">
            {editing && (
              <button className="btn btn-danger" onClick={remove}>삭제</button>
            )}
            {editing && !isParent && (
              <button className="btn btn-ghost" onClick={duplicate}>복제</button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-[11px] text-ink-faint sm:inline">Ctrl/⌘+Enter 저장 · Esc 닫기</span>
            <button className="btn btn-ghost" onClick={onClose}>취소</button>
            <button className="btn btn-primary" onClick={save} title="Ctrl+Enter">저장</button>
          </div>
        </div>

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
  // 완료 후 템플릿 저장 단계 (구글 캘린더식 '다음 행동' 확인)
  const [outcome, setOutcome] = useState<CompleteOutcome | null>(null)
  const [saveNote, setSaveNote] = useState<string | null>(null)
  if (!task) return null

  const complete = () => {
    const r = store.completeTask(taskId, actualHours)
    // 상위까지 완료됐고 주기 업무면 템플릿 저장을 물어본다
    if (r.allDone && r.templatable) setOutcome(r)
    else onClose()
  }

  const saveToTemplate = (asNew: boolean) => {
    if (!outcome?.topTaskId) return
    const r = store.saveTemplateFromTask(outcome.topTaskId, { asNew })
    if (!r.ok) { setSaveNote(r.error); return }
    onClose()
  }

  if (outcome) {
    const fromTemplate = Boolean(outcome.fromTemplateId)
    return (
      <Modal title="업무 프로세스 템플릿에 저장" onClose={onClose}>
        <div className="flex flex-col gap-3.5 text-sm">
          <p className="m-0 font-semibold">
            ✓ {outcome.topTitle} 완료
            {outcome.childCount > 0 && <span className="font-normal text-ink-soft"> (하위 {outcome.childCount}건 포함)</span>}
          </p>
          <p className="m-0 leading-6">
            {fromTemplate
              ? '이 업무는 기존 템플릿에서 생성됐습니다. 이번 회차의 실제 공수·체크리스트·하위 구성을 그 템플릿의 새 버전으로 반영할까요?'
              : `이번 업무${outcome.childCount > 0 ? '와 하위 구성' : ''}을 업무 프로세스 템플릿으로 저장할까요? 다음 주기에 그대로 불러올 수 있습니다.`}
          </p>
          {saveNote && <p role="alert" className="m-0 font-medium text-risk-text">{saveNote}</p>}
          <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
            <button className="btn btn-ghost" onClick={onClose}>저장 안 함</button>
            {fromTemplate && (
              <button className="btn btn-ghost" onClick={() => saveToTemplate(true)}>새 템플릿으로</button>
            )}
            <button className="btn btn-primary" onClick={() => saveToTemplate(false)}>
              {fromTemplate ? '기존 템플릿에 반영' : '템플릿으로 저장'}
            </button>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title="완료 처리" onClose={onClose}>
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
    </Modal>
  )
}
