import { format } from 'date-fns'
import { create } from 'zustand'
import type { AppData, Repository } from '../data/repository'
import { CorruptDataError, defaultSettings, emptyData, MemoryRepository } from '../data/repository'
import { exportJson, importJson } from '../data/localStorageRepository'
import { hashPassword } from '../data/auth'
import { initialPasswordFor, validateEmployeeNo, validateNewPassword } from '../domain/employee'
import { makeSeed } from '../data/seed'
import { leafProgress } from '../domain/progress'
import { instantiateTemplate, nextPeriod, refineTemplate, type Period, seriesOccurrences } from '../domain/recurrence'
import { divideHours, splitPeriod } from '../domain/effort'
import { validateFieldDef } from '../domain/customFields'
import { newId as makeId } from '../domain/uid'
import type {
  CapacityLabel, ChecklistItem, CustomField, CycleType, FeedbackCategory, FeedbackPost,
  FeedbackReply, FeedbackStatus, ID, Member,
  PartSettings, RecurrenceRule, Task, TaskStatus, TaskTemplate, TemplateChild, TemplateRevision,
} from '../types'

export interface TaskInput {
  title: string
  description?: string
  cycleType: CycleType
  assigneeId?: ID
  startDate: string
  endDate: string
  estimatedHours: number
  progress: number
  checklist: ChecklistItem[]
  customFields?: Record<ID, ID>
  parentTaskId?: ID
}

export interface ChildRowInput {
  title: string
  assigneeIds: ID[] // 여러 명이면 담당자별로 쪼갠다
  startDate: string // '' 이면 상위 일정 사용
  endDate: string
  estimatedHours: number
  checklist?: ChecklistItem[] // 완료 조건 — 상위와 같은 방식으로 입력
}

export type ActionResult = { ok: true } | { ok: false; error: string }
export type CreateResult = { ok: true; id: ID } | { ok: false; error: string }
export type TemplateDraft =
  Omit<TaskTemplate, 'id' | 'partId' | 'updatedAt' | 'version' | 'history'> & { id?: ID }
/** 완료 처리 결과 — 템플릿 저장 안내에 필요한 맥락 */
export interface CompleteOutcome {
  canRefineTemplate: boolean
  allDone: boolean // 상위까지 전부 완료됐는가
  topTaskId?: ID
  topTitle?: string
  fromTemplateId?: ID // 출처 템플릿 (있으면 그 템플릿에 반영)
  templatable: boolean // 주기 업무라 템플릿으로 만들 수 있는가
  childCount: number
}
export type TemplateSaveResult =
  | { ok: true; templateId: ID; version: number; created: boolean }
  | { ok: false; error: string }

/** 두 템플릿 내용을 비교해 사람이 읽는 변경 요약을 만든다 */
export function diffTemplate(
  before: Pick<TaskTemplate, 'title' | 'description' | 'estimatedHours' | 'checklist' | 'children' | 'cycleType' | 'defaultAssigneeId'> | undefined,
  after: Pick<TaskTemplate, 'title' | 'description' | 'estimatedHours' | 'checklist' | 'children' | 'cycleType' | 'defaultAssigneeId'>,
): string[] {
  if (!before) return ['템플릿 생성']
  const out: string[] = []
  if (before.title !== after.title) out.push(`제목: ${before.title} → ${after.title}`)
  if (before.cycleType !== after.cycleType) out.push(`주기: ${before.cycleType} → ${after.cycleType}`)
  if (before.estimatedHours !== after.estimatedHours) {
    out.push(`예상 공수: ${before.estimatedHours}h → ${after.estimatedHours}h`)
  }
  if ((before.description ?? '') !== (after.description ?? '')) out.push('상세 내용 변경')
  if (before.defaultAssigneeId !== after.defaultAssigneeId) out.push('기본 담당자 변경')
  const bc = before.checklist.map((c) => c.text)
  const ac = after.checklist.map((c) => c.text)
  if (bc.join('|') !== ac.join('|')) {
    const added = ac.filter((t) => !bc.includes(t)).length
    const removed = bc.filter((t) => !ac.includes(t)).length
    out.push(`체크리스트 ${ac.length}개 (추가 ${added} · 삭제 ${removed})`)
  }
  const bch = before.children.map((c) => `${c.title}:${c.estimatedHours}`)
  const ach = after.children.map((c) => `${c.title}:${c.estimatedHours}`)
  if (bch.join('|') !== ach.join('|')) {
    out.push(`하위 TASK ${before.children.length}개 → ${after.children.length}개`)
  }
  return out.length > 0 ? out : ['변경 없음']
}
export interface GenResult {
  templateId: ID
  title: string
  result: 'CREATED' | 'DUPLICATE' | 'SKIPPED'
}

export function validateTaskInput(input: TaskInput, settings: PartSettings, tasks: Task[]): string | null {
  if (!input.title.trim()) return '제목을 입력하세요.'
  if (input.startDate > input.endDate) return '시작일이 마감일보다 늦을 수 없습니다.'
  const unit = settings.hourUnit
  if (input.estimatedHours < unit) return `예상 공수는 최소 ${unit}h입니다.`
  if (Math.abs(Math.round(input.estimatedHours / unit) * unit - input.estimatedHours) > 1e-9) {
    return `예상 공수는 ${unit}h 단위로 입력하세요.`
  }
  if (input.progress < 0 || input.progress > 100) return '진행률은 0~100 사이여야 합니다.'
  if (input.parentTaskId) {
    const parent = tasks.find((t) => t.id === input.parentTaskId)
    if (!parent) return '상위 TASK를 찾을 수 없습니다.'
    if (parent.parentTaskId) return '하위 TASK 아래에는 추가할 수 없습니다 (최대 2단계).'
  }
  return null
}

export function partData(data: AppData) {
  const partId = data.currentPartId
  return {
    part: data.parts.find((p) => p.id === partId),
    members: data.members.filter((m) => m.partId === partId),
    tasks: data.tasks.filter((t) => t.partId === partId),
    templates: data.templates.filter((t) => t.partId === partId),
    overrides: data.capacityOverrides.filter((c) => c.partId === partId),
    settings: data.settings.find((s) => s.partId === partId) ?? defaultSettings(partId ?? ''),
    feedback: data.feedback.filter((f) => f.partId === partId),
  }
}

export interface AppStore {
  data: AppData
  loadError: boolean
  resetData(): void
  addPart(name: string, leaderName: string): ID
  renamePart(id: ID, name: string): void
  switchPart(id: ID): void
  switchMember(id: ID | undefined): void
  login(memberId: ID, password?: string): Promise<ActionResult>
  logout(): void
  setPassword(memberId: ID, password: string | null): Promise<void>
  addMember(name: string, role: Member['role'], employeeNo: string): ActionResult
  setEmployeeNo(memberId: ID, employeeNo: string): ActionResult
  /** 본인 비밀번호 변경 — 규칙 검사 후 강제 변경 상태 해제 */
  changeOwnPassword(memberId: ID, password: string): Promise<ActionResult>
  /** 파트장 초기화 — 사번1234!로 되돌리고 다시 강제 변경 상태로 */
  resetPasswordToInitial(memberId: ID): Promise<ActionResult>
  removeMember(id: ID): void
  updateSettings(patch: Partial<PartSettings>): void
  /** 저장소를 교체하고 상태를 갈아끼운다 (서버 연결·원격 변경 수신용) */
  attachRepository(next: Repository, data: AppData): void
  /** 저장 없이 상태만 반영 (다른 사람이 바꾼 내용 수신) */
  receiveRemote(data: AppData): void
  createTask(input: TaskInput): CreateResult
  createTaskForAssignees(input: TaskInput, assigneeIds: ID[]): CreateResult
  splitTask(taskId: ID, n: number): ActionResult
  createTaskWithChildren(input: TaskInput, children: ChildRowInput[]): CreateResult
  createRecurringTasks(input: TaskInput, rule: RecurrenceRule): CreateResult
  deleteSeriesTasks(taskId: ID, scope: 'ONE' | 'FOLLOWING' | 'ALL'): void
  saveCustomField(def: { id?: ID; name: string; isHeader: boolean; options: { id?: ID; label: string }[] }): ActionResult
  deleteCustomField(fieldId: ID): void
  updateTask(id: ID, patch: Partial<TaskInput>): ActionResult
  deleteTask(id: ID): void
  toggleChecklistItem(taskId: ID, itemId: ID): void
  /** 일 뷰 시간대 배치 — 'HH:mm' 시작 시각, null이면 그 날짜 배치 해제 */
  setPlannedStart(taskId: ID, date: string, time: string | null): ActionResult
  setProgress(taskId: ID, progress: number): void
  setStatus(taskId: ID, status: TaskStatus): void
  completeTask(taskId: ID, actualHours?: number): CompleteOutcome
  refineTemplateFrom(taskId: ID): void
  generateNextPeriods(templateIds: ID[], todayISO: string): GenResult[]
  setCapacity(memberId: ID, date: string, availableHours: number, label: CapacityLabel): void
  clearCapacity(memberId: ID, date: string): void
  saveTemplate(tpl: TemplateDraft): void
  /** TASK(하위 포함)를 템플릿으로 등록하거나, 출처 템플릿에 변경사항을 반영한다 */
  saveTemplateFromTask(taskId: ID, opts?: { asNew?: boolean; title?: string }): TemplateSaveResult
  deleteTemplate(id: ID): void
  /** 개선 요청 게시판 — 작성·답글은 누구나, 상태 변경은 파트장만 */
  createFeedback(input: { category: FeedbackCategory; title: string; body: string }): CreateResult
  /** 글 수정 — 작성자 본인 또는 파트장. editedAt에 '(수정됨)' 시각이 남는다 */
  updateFeedback(postId: ID, patch: { category?: FeedbackCategory; title?: string; body?: string }): ActionResult
  addFeedbackReply(postId: ID, body: string): ActionResult
  /** 답글 수정 — 작성자 본인 또는 파트장 */
  updateFeedbackReply(postId: ID, replyId: ID, body: string): ActionResult
  setFeedbackStatus(postId: ID, status: FeedbackStatus): ActionResult
  deleteFeedback(postId: ID): ActionResult
  deleteFeedbackReply(postId: ID, replyId: ID): ActionResult
  exportData(): string
  importData(text: string): ActionResult
}

export function createAppStore(initialRepo: Repository, todayForSeed?: string) {
  let repo = initialRepo
  const nowISO = () => new Date().toISOString()
  const newId = () => makeId()

  // 템플릿 저장의 공통 마무리: 버전을 올리고 변경 이력을 남긴다 (최신이 앞)
  const withRevision = (
    d: AppData,
    base: Partial<TaskTemplate> & Pick<TaskTemplate, 'id' | 'partId'>,
    prev: TaskTemplate | undefined,
    action: TemplateRevision['action'],
    changes: string[],
    sourceTaskId?: ID,
  ): TaskTemplate => {
    const me = d.members.find((m) => m.id === d.loggedInMemberId)
    const version = (prev?.version ?? 0) + 1
    const revision: TemplateRevision = {
      version,
      at: nowISO(),
      byMemberId: me?.id,
      byName: me?.name ?? '알 수 없음',
      action,
      changes,
      sourceTaskId,
    }
    return {
      ...(base as TaskTemplate),
      version,
      history: [revision, ...(prev?.history ?? [])].slice(0, 50), // 최근 50건 보관
      updatedAt: revision.at,
    }
  }
  const seedToday = () => todayForSeed ?? format(new Date(), 'yyyy-MM-dd')

  let initial: AppData
  let initialLoadError = false
  try {
    const loaded = repo.load()
    initial = loaded ?? makeSeed(seedToday())
    if (!loaded) repo.save(initial)
  } catch (e) {
    if (!(e instanceof CorruptDataError)) throw e
    initial = emptyData()
    initialLoadError = true
  }

  return create<AppStore>()((set, get) => {
    const commit = (next: AppData) => {
      if (!get().loadError) repo.save(next)
      set({ data: next })
    }
    const settingsOf = (partId: ID): PartSettings =>
      get().data.settings.find((s) => s.partId === partId) ?? defaultSettings(partId)
    const mapTask = (id: ID, fn: (t: Task) => Task) => {
      const d = get().data
      commit({
        ...d,
        tasks: d.tasks.map((t) => (t.id === id ? { ...fn(t), updatedAt: nowISO() } : t)),
      })
    }

    return {
      data: initial,
      loadError: initialLoadError,

      attachRepository(next, data) {
        repo = next
        set({ data, loadError: false })
      },

      receiveRemote(data) {
        set({ data })
      },

      resetData() {
        set({ loadError: false })
        commit(makeSeed(seedToday()))
      },

      addPart(name, leaderName) {
        const id = newId()
        const d = get().data
        commit({
          ...d,
          parts: [...d.parts, { id, name, createdAt: nowISO() }],
          members: [...d.members, { id: newId(), partId: id, name: leaderName, role: 'LEADER' }],
          settings: [...d.settings, defaultSettings(id)],
        })
        return id
      },

      renamePart(id, name) {
        const d = get().data
        commit({ ...d, parts: d.parts.map((p) => (p.id === id ? { ...p, name } : p)) })
      },

      switchPart(id) {
        const d = get().data
        const first = d.members.find((m) => m.partId === id)
        commit({ ...d, currentPartId: id, currentMemberId: first?.id })
      },

      switchMember(id) {
        commit({ ...get().data, currentMemberId: id })
      },

      async login(memberId, password) {
        const d = get().data
        const member = d.members.find((m) => m.id === memberId)
        if (!member) return { ok: false, error: '구성원을 찾을 수 없습니다.' }
        if (member.passwordHash) {
          if (!password || (await hashPassword(password)) !== member.passwordHash) {
            return { ok: false, error: '비밀번호가 올바르지 않습니다.' }
          }
        }
        commit({
          ...get().data,
          loggedInMemberId: member.id,
          currentPartId: member.partId,
          currentMemberId: member.id,
        })
        return { ok: true }
      },

      logout() {
        commit({ ...get().data, loggedInMemberId: undefined })
      },

      // 주의: 파트장 전용 제한은 UI 계층(SettingsScreen)에만 있음 — 새 화면에서 노출 시 재검토
      async setPassword(memberId, password) {
        const passwordHash = password === null ? undefined : await hashPassword(password)
        const d = get().data
        commit({
          ...d,
          members: d.members.map((m) => (m.id === memberId ? { ...m, passwordHash } : m)),
        })
      },

      addMember(name, role, employeeNo) {
        const d = get().data
        if (!d.currentPartId) return { ok: false, error: '파트를 먼저 선택하세요.' }
        if (!name.trim()) return { ok: false, error: '이름을 입력하세요.' }
        const err = validateEmployeeNo(employeeNo)
        if (err) return { ok: false, error: err }
        const no = employeeNo.trim()
        if (d.members.some((m) => m.employeeNo === no)) {
          return { ok: false, error: `이미 등록된 사번입니다: ${no}` }
        }
        const id = newId()
        commit({
          ...d,
          members: [...d.members, {
            id, partId: d.currentPartId, name: name.trim(), employeeNo: no, role,
            mustChangePassword: true, // 초기 비밀번호(사번1234!) 상태
          }],
        })
        // 단독 모드에서도 서버와 같은 초기 비밀번호 규칙을 적용한다
        void hashPassword(initialPasswordFor(no)).then((h) => {
          const cur = get().data
          commit({
            ...cur,
            members: cur.members.map((m) => (m.id === id ? { ...m, passwordHash: h } : m)),
          })
        })
        return { ok: true }
      },

      setEmployeeNo(memberId, employeeNo) {
        const d = get().data
        const err = validateEmployeeNo(employeeNo)
        if (err) return { ok: false, error: err }
        const no = employeeNo.trim()
        if (d.members.some((m) => m.employeeNo === no && m.id !== memberId)) {
          return { ok: false, error: `이미 등록된 사번입니다: ${no}` }
        }
        commit({
          ...d,
          members: d.members.map((m) => (m.id === memberId ? { ...m, employeeNo: no } : m)),
        })
        return { ok: true }
      },

      async changeOwnPassword(memberId, password) {
        const d = get().data
        const me = d.members.find((m) => m.id === memberId)
        const err = validateNewPassword(password, me?.employeeNo)
        if (err) return { ok: false, error: err }
        const hash = await hashPassword(password)
        const cur = get().data
        commit({
          ...cur,
          members: cur.members.map((m) =>
            (m.id === memberId ? { ...m, passwordHash: hash, mustChangePassword: false } : m)),
        })
        return { ok: true }
      },

      async resetPasswordToInitial(memberId) {
        const d = get().data
        const target = d.members.find((m) => m.id === memberId)
        if (!target) return { ok: false, error: '구성원을 찾을 수 없습니다.' }
        const err = validateEmployeeNo(target.employeeNo)
        if (err) return { ok: false, error: '사번이 없는 계정입니다. 사번을 먼저 등록하세요.' }
        const hash = await hashPassword(initialPasswordFor(target.employeeNo!))
        const cur = get().data
        commit({
          ...cur,
          members: cur.members.map((m) =>
            (m.id === memberId ? { ...m, passwordHash: hash, mustChangePassword: true } : m)),
        })
        return { ok: true }
      },

      removeMember(id) {
        const d = get().data
        if (id === d.loggedInMemberId) return // 로그인한 본인은 제거 불가
        commit({
          ...d,
          members: d.members.filter((m) => m.id !== id),
          tasks: d.tasks.map((t) =>
            t.assigneeId === id ? { ...t, assigneeId: undefined, updatedAt: nowISO() } : t),
          capacityOverrides: d.capacityOverrides.filter((c) => c.memberId !== id),
          currentMemberId: d.currentMemberId === id ? undefined : d.currentMemberId,
        })
      },

      updateSettings(patch) {
        const d = get().data
        if (!d.currentPartId) return
        const cur = settingsOf(d.currentPartId)
        commit({
          ...d,
          settings: [
            ...d.settings.filter((s) => s.partId !== d.currentPartId),
            { ...cur, ...patch, partId: d.currentPartId },
          ],
        })
      },

      saveCustomField(def) {
        const d = get().data
        if (!d.currentPartId) return { ok: false, error: '파트를 먼저 선택하세요.' }
        const err = validateFieldDef(def)
        if (err) return { ok: false, error: err }
        const cur = settingsOf(d.currentPartId)
        const field: CustomField = {
          id: def.id ?? newId(),
          name: def.name.trim(),
          isHeader: def.isHeader,
          options: def.options.map((o) => ({ id: o.id ?? newId(), label: o.label.trim() })),
        }
        const existing = cur.customFields ?? []
        const exists = existing.some((f) => f.id === field.id)
        get().updateSettings({
          customFields: exists
            ? existing.map((f) => (f.id === field.id ? field : f))
            : [...existing, field],
        })
        return { ok: true }
      },

      deleteCustomField(fieldId) {
        const d = get().data
        if (!d.currentPartId) return
        const cur = settingsOf(d.currentPartId)
        // 설정에서 제거하고 TASK에 남은 값도 정리
        commit({
          ...d,
          settings: [
            ...d.settings.filter((s) => s.partId !== d.currentPartId),
            { ...cur, customFields: (cur.customFields ?? []).filter((f) => f.id !== fieldId) },
          ],
          tasks: d.tasks.map((t) => {
            if (!t.customFields || !(fieldId in t.customFields)) return t
            const rest = { ...t.customFields }
            delete rest[fieldId]
            return { ...t, customFields: rest, updatedAt: nowISO() }
          }),
        })
      },

      createTask(input) {
        const d = get().data
        if (!d.currentPartId) return { ok: false, error: '파트를 먼저 선택하세요.' }
        const err = validateTaskInput(input, settingsOf(d.currentPartId), d.tasks)
        if (err) return { ok: false, error: err }
        if (input.parentTaskId && !input.assigneeId) return { ok: false, error: '하위 TASK는 담당자가 필요합니다.' }
        const id = newId()
        const task: Task = {
          id, partId: d.currentPartId, ...input,
          status: 'TODO', createdAt: nowISO(), updatedAt: nowISO(),
        }
        commit({ ...d, tasks: [...d.tasks, task] })
        return { ok: true, id }
      },

      // 반복 설정: 규칙에 따른 회차를 한 번에 생성 (각 회차는 독립 TASK, seriesId 공유)
      createRecurringTasks(input, rule) {
        const d = get().data
        if (!d.currentPartId) return { ok: false, error: '파트를 먼저 선택하세요.' }
        if (input.cycleType === 'SINGLE' || input.cycleType === 'ONGOING') {
          return { ok: false, error: '반복 설정은 주기 업무에서만 쓸 수 있습니다.' }
        }
        const settings = settingsOf(d.currentPartId)
        const err = validateTaskInput(input, settings, d.tasks)
        if (err) return { ok: false, error: err }
        if (rule.end.type === 'UNTIL' && rule.end.date < input.startDate) {
          return { ok: false, error: '반복 종료 날짜가 시작일보다 빠릅니다.' }
        }
        if (rule.end.type === 'COUNT' && rule.end.count < 1) {
          return { ok: false, error: '반복 횟수는 1회 이상이어야 합니다.' }
        }
        const occ = seriesOccurrences(input.cycleType, rule, input.startDate, input.endDate, settings)
        if (occ.length === 0) return { ok: false, error: '생성할 회차가 없습니다. 반복 설정을 확인하세요.' }
        const seriesId = newId()
        const now = nowISO()
        const created: Task[] = occ.map((o) => ({
          id: newId(), partId: d.currentPartId!,
          cycleType: input.cycleType, title: input.title,
          description: input.description,
          assigneeId: input.assigneeId,
          startDate: o.start, endDate: o.end,
          status: 'TODO', estimatedHours: input.estimatedHours, progress: 0,
          checklist: input.checklist.map((c) => ({ id: newId(), text: c.text, done: false })),
          customFields: input.customFields,
          seriesId, recurrence: rule,
          createdAt: now, updatedAt: now,
        }))
        commit({ ...d, tasks: [...d.tasks, ...created] })
        return { ok: true, id: created[0].id }
      },

      // 멀티 담당: 2명 이상이면 상위 TASK + 담당자별 하위로 분할 (공수 균등, 합 보존)
      createTaskForAssignees(input, assigneeIds) {
        const ids = [...new Set(assigneeIds.filter(Boolean))]
        if (ids.length <= 1) {
          return get().createTask({ ...input, assigneeId: ids[0] })
        }
        const d = get().data
        if (!d.currentPartId) return { ok: false, error: '파트를 먼저 선택하세요.' }
        const unit = settingsOf(d.currentPartId).hourUnit
        if (input.estimatedHours < ids.length * unit) {
          return { ok: false, error: `공수가 부족합니다. 최소 ${ids.length * unit}h(인원수×${unit}h) 이상이어야 분할할 수 있습니다.` }
        }
        const parentResult = get().createTask({
          ...input, assigneeId: undefined, checklist: [], parentTaskId: undefined,
        })
        if (!parentResult.ok) return parentResult
        const shares = divideHours(input.estimatedHours, ids.length, unit)
        for (let i = 0; i < ids.length; i++) {
          const childResult = get().createTask({
            ...input,
            parentTaskId: parentResult.id,
            assigneeId: ids[i],
            estimatedHours: shares[i],
            progress: 0,
            checklist: input.checklist.map((c) => ({ ...c, id: newId(), done: false })),
          })
          if (!childResult.ok) return childResult
        }
        return parentResult
      },

      // 구간 나누기: 단일 TASK를 N개의 연속 하위 구간으로 분할 (기간·공수 분할, 담당 유지,
      // 체크리스트는 마지막 구간으로, 수동 진행률은 1차 구간이 승계)
      splitTask(taskId, n) {
        const d = get().data
        const t = d.tasks.find((x) => x.id === taskId)
        if (!t) return { ok: false, error: 'TASK를 찾을 수 없습니다.' }
        if (t.parentTaskId) return { ok: false, error: '하위 TASK는 구간으로 나눌 수 없습니다.' }
        if (d.tasks.some((x) => x.parentTaskId === taskId)) {
          return { ok: false, error: '이미 하위 TASK가 있습니다.' }
        }
        const settings = settingsOf(t.partId)
        const periods = splitPeriod(t.startDate, t.endDate, n, settings)
        if (!periods) return { ok: false, error: '기간의 영업일 수가 구간 수보다 적습니다.' }
        if (t.estimatedHours < n * settings.hourUnit) {
          return { ok: false, error: `공수가 부족합니다. 최소 ${n * settings.hourUnit}h 이상이어야 나눌 수 있습니다.` }
        }
        const shares = divideHours(t.estimatedHours, n, settings.hourUnit)
        const manualProgress = t.checklist.length > 0 ? 0 : t.progress
        const children: Task[] = periods.map((p, i) => ({
          id: newId(),
          partId: t.partId,
          parentTaskId: t.id,
          templateId: t.templateId,
          cycleType: t.cycleType,
          title: `${t.title} (${i + 1}차)`,
          description: t.description,
          assigneeId: t.assigneeId,
          startDate: p.start,
          endDate: p.end,
          status: i === 0 && t.status !== 'TODO' ? t.status : 'TODO',
          estimatedHours: shares[i],
          progress: i === 0 ? manualProgress : 0,
          checklist: i === n - 1 ? t.checklist : [],
          createdAt: nowISO(),
          updatedAt: nowISO(),
        }))
        commit({
          ...d,
          tasks: [
            ...d.tasks.map((x) =>
              x.id === taskId ? { ...x, checklist: [], updatedAt: nowISO() } : x),
            ...children,
          ],
        })
        return { ok: true }
      },

      // 상위+하위 일괄 생성: 전부 검증 후 단일 커밋 (원자성)
      createTaskWithChildren(input, childRows) {
        const d = get().data
        if (!d.currentPartId) return { ok: false, error: '파트를 먼저 선택하세요.' }
        const settings = settingsOf(d.currentPartId)
        const parentErr = validateTaskInput({ ...input, parentTaskId: undefined }, settings, d.tasks)
        if (parentErr) return { ok: false, error: `상위: ${parentErr}` }
        // 하위 행: 담당자 여러 명이면 담당자별로 쪼개고 공수를 균등 분할, 날짜 미지정은 상위 일정 사용
        const childInputs: TaskInput[] = []
        for (let i = 0; i < childRows.length; i++) {
          const c = childRows[i]
          const ids = [...new Set(c.assigneeIds.filter(Boolean))]
          if (ids.length === 0) return { ok: false, error: `하위 ${i + 1}행: 담당자가 필요합니다.` }
          if (c.estimatedHours < ids.length * settings.hourUnit) {
            return { ok: false, error: `하위 ${i + 1}행: 담당자 ${ids.length}명에 나누려면 최소 ${ids.length * settings.hourUnit}h가 필요합니다.` }
          }
          const shares = divideHours(c.estimatedHours, ids.length, settings.hourUnit)
          ids.forEach((assigneeId, k) => {
            childInputs.push({
              title: c.title,
              cycleType: input.cycleType,
              assigneeId,
              startDate: c.startDate || input.startDate,
              endDate: c.endDate || input.endDate,
              estimatedHours: shares[k],
              progress: 0,
              checklist: (c.checklist ?? []).map((i2) => ({ id: newId(), text: i2.text, done: false })),
              customFields: input.customFields,
            })
          })
          const err = validateTaskInput(childInputs[childInputs.length - 1], settings, d.tasks)
          if (err) return { ok: false, error: `하위 ${i + 1}행: ${err}` }
        }
        const parentId = newId()
        const parent: Task = {
          id: parentId, partId: d.currentPartId, ...input,
          checklist: [],
          status: 'TODO', createdAt: nowISO(), updatedAt: nowISO(),
        }
        const children: Task[] = childInputs.map((c) => ({
          id: newId(), partId: d.currentPartId!, parentTaskId: parentId, ...c,
          status: 'TODO', createdAt: nowISO(), updatedAt: nowISO(),
        }))
        commit({ ...d, tasks: [...d.tasks, parent, ...children] })
        return { ok: true, id: parentId }
      },

      updateTask(id, patch) {
        const d = get().data
        const prev = d.tasks.find((t) => t.id === id)
        if (!prev) return { ok: false, error: 'TASK를 찾을 수 없습니다.' }
        const merged: TaskInput = {
          title: patch.title ?? prev.title,
          description: 'description' in patch ? patch.description : prev.description,
          cycleType: patch.cycleType ?? prev.cycleType,
          assigneeId: 'assigneeId' in patch ? patch.assigneeId : prev.assigneeId,
          startDate: patch.startDate ?? prev.startDate,
          endDate: patch.endDate ?? prev.endDate,
          estimatedHours: patch.estimatedHours ?? prev.estimatedHours,
          progress: patch.progress ?? prev.progress,
          checklist: patch.checklist ?? prev.checklist,
          customFields: 'customFields' in patch ? patch.customFields : prev.customFields,
          parentTaskId: prev.parentTaskId, // 계층 이동은 1차 미지원
        }
        const err = validateTaskInput(merged, settingsOf(prev.partId), d.tasks)
        if (err) return { ok: false, error: err }
        // 체크리스트 전부 삭제 → 마지막 자동 진행률을 수동값으로 승계 (스펙 엣지 #4)
        const progress =
          prev.checklist.length > 0 && merged.checklist.length === 0
            ? leafProgress(prev)
            : merged.progress
        mapTask(id, (t) => ({ ...t, ...merged, progress }))
        return { ok: true }
      },

      deleteTask(id) {
        const d = get().data
        commit({ ...d, tasks: d.tasks.filter((t) => t.id !== id && t.parentTaskId !== id) })
      },

      // 반복 시리즈 삭제 — 구글 캘린더식 범위 선택 (이 TASK만 / 이후 전체 / 전체)
      deleteSeriesTasks(taskId, scope) {
        const d = get().data
        const t = d.tasks.find((x) => x.id === taskId)
        if (!t) return
        if (!t.seriesId || scope === 'ONE') {
          get().deleteTask(taskId)
          return
        }
        const targets = new Set(
          d.tasks
            .filter((x) => x.seriesId === t.seriesId)
            .filter((x) => scope === 'ALL' ||
              x.startDate > t.startDate || (x.startDate === t.startDate && x.id >= t.id))
            .map((x) => x.id),
        )
        targets.add(taskId)
        commit({
          ...d,
          tasks: d.tasks.filter((x) => !targets.has(x.id) && !(x.parentTaskId && targets.has(x.parentTaskId))),
        })
      },

      toggleChecklistItem(taskId, itemId) {
        mapTask(taskId, (t) => {
          const checklist = t.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c))
          // 항목을 하나라도 체크하면 착수한 것으로 본다 (예정 → 진행 중 자동 전환)
          const started = checklist.some((c) => c.done)
          return {
            ...t,
            checklist,
            status: t.status === 'TODO' && started ? 'IN_PROGRESS' : t.status,
          }
        })
      },

      setPlannedStart(taskId, date, time) {
        const d = get().data
        if (!d.tasks.some((x) => x.id === taskId)) return { ok: false, error: 'TASK를 찾을 수 없습니다.' }
        if (time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
          return { ok: false, error: '시각은 HH:mm 형식이어야 합니다.' }
        }
        mapTask(taskId, (x) => {
          const plannedStarts = { ...x.plannedStarts }
          if (time === null) delete plannedStarts[date]
          else plannedStarts[date] = time
          return {
            ...x,
            plannedStarts: Object.keys(plannedStarts).length > 0 ? plannedStarts : undefined,
          }
        })
        return { ok: true }
      },

      setProgress(taskId, progress) {
        const t = get().data.tasks.find((x) => x.id === taskId)
        if (!t || t.checklist.length > 0) return // 체크리스트 TASK는 수동 입력 잠김
        mapTask(taskId, (x) => ({ ...x, progress: Math.min(100, Math.max(0, progress)) }))
      },

      setStatus(taskId, status) {
        // DONE 전환은 completeTask를 쓸 것. 되돌리기는 actualHours 보존 (스펙 엣지 #5)
        mapTask(taskId, (t) => ({ ...t, status }))
      },

      completeTask(taskId, actualHours) {
        const before = get().data.tasks.find((x) => x.id === taskId)
        if (!before) return { canRefineTemplate: false, allDone: false, templatable: false, childCount: 0 }
        mapTask(taskId, (t) => ({
          ...t,
          status: 'DONE',
          progress: 100,
          actualHours: actualHours ?? t.actualHours,
          checklist: t.checklist.map((c) => ({ ...c, done: true })),
        }))
        let d = get().data
        const topId = before.parentTaskId ?? before.id
        let top = d.tasks.find((x) => x.id === topId)
        if (!top) return { canRefineTemplate: false, allDone: false, templatable: false, childCount: 0 }
        const siblings = d.tasks.filter((x) => x.parentTaskId === topId)
        const allDone = siblings.length === 0
          ? d.tasks.find((x) => x.id === topId)?.status === 'DONE'
          : siblings.every((s) => s.status === 'DONE')
        // 하위가 모두 끝났으면 상위도 완료로 올린다 (실제 공수는 하위 합계)
        if (allDone && siblings.length > 0 && top.status !== 'DONE') {
          mapTask(topId, (t) => ({
            ...t,
            status: 'DONE',
            progress: 100,
            actualHours: siblings.reduce((s, c) => s + (c.actualHours ?? c.estimatedHours), 0),
          }))
          d = get().data
          top = d.tasks.find((x) => x.id === topId) ?? top
        }
        const canRefineTemplate = Boolean(
          top.templateId &&
          top.cycleType !== 'SINGLE' &&
          allDone &&
          d.templates.some((tp) => tp.id === top.templateId),
        )
        return {
          canRefineTemplate,
          allDone,
          topTaskId: topId,
          topTitle: top.title,
          fromTemplateId: top.templateId && d.templates.some((tp) => tp.id === top.templateId)
            ? top.templateId : undefined,
          templatable: top.cycleType !== 'SINGLE',
          childCount: siblings.length,
        }
      },

      refineTemplateFrom(taskId) {
        const d = get().data
        const t = d.tasks.find((x) => x.id === taskId)
        if (!t) return
        const topId = t.parentTaskId ?? t.id
        const top = d.tasks.find((x) => x.id === topId)
        const tpl = d.templates.find((tp) => tp.id === top?.templateId)
        if (!top || !tpl) return
        const children = d.tasks.filter((x) => x.parentTaskId === topId)
        const refined = refineTemplate(tpl, top, children, nowISO())
        const changes = diffTemplate(tpl, refined)
        if (changes.length === 1 && changes[0] === '변경 없음') return
        const versioned = withRevision(d, refined, tpl, 'REFINED_FROM_TASK', changes, top.id)
        commit({
          ...d,
          templates: d.templates.map((tp) => (tp.id === tpl.id ? versioned : tp)),
        })
      },

      generateNextPeriods(templateIds, todayISO) {
        let next = get().data
        const results: GenResult[] = []
        for (const tplId of templateIds) {
          const tpl = next.templates.find((t) => t.id === tplId)
          if (!tpl) {
            results.push({ templateId: tplId, title: '(삭제됨)', result: 'SKIPPED' })
            continue
          }
          const cal = next.settings.find((s) => s.partId === tpl.partId) ?? defaultSettings(tpl.partId)
          const period: Period | null =
            tpl.cycleType === 'ONGOING'
              ? { start: todayISO, end: todayISO, periodKey: `ONGOING-${todayISO}` }
              : nextPeriod(tpl.cycleType, todayISO, cal)
          if (!period) {
            results.push({ templateId: tplId, title: tpl.title, result: 'SKIPPED' })
            continue
          }
          if (tpl.lastGeneratedPeriodKey === period.periodKey) {
            results.push({ templateId: tplId, title: tpl.title, result: 'DUPLICATE' })
            continue
          }
          const gen = instantiateTemplate(tpl, period, newId, nowISO())
          next = {
            ...next,
            tasks: [...next.tasks, gen.parent, ...gen.children],
            templates: next.templates.map((t) =>
              t.id === tplId ? { ...t, lastGeneratedPeriodKey: period.periodKey } : t),
          }
          results.push({ templateId: tplId, title: tpl.title, result: 'CREATED' })
        }
        commit(next)
        return results
      },

      setCapacity(memberId, date, availableHours, label) {
        const d = get().data
        if (!d.currentPartId) return
        const rest = d.capacityOverrides.filter((c) => !(c.memberId === memberId && c.date === date))
        commit({
          ...d,
          capacityOverrides: [
            ...rest,
            { id: newId(), partId: d.currentPartId, memberId, date, availableHours, label },
          ],
        })
      },

      clearCapacity(memberId, date) {
        const d = get().data
        commit({
          ...d,
          capacityOverrides: d.capacityOverrides.filter(
            (c) => !(c.memberId === memberId && c.date === date)),
        })
      },

      saveTemplate(tpl) {
        const d = get().data
        if (!d.currentPartId) return
        const existing = tpl.id ? d.templates.find((t) => t.id === tpl.id) : undefined
        const changes = diffTemplate(existing, tpl)
        // 내용이 그대로면 새 버전을 만들지 않는다
        if (existing && changes.length === 1 && changes[0] === '변경 없음') return
        const full = withRevision(
          d,
          { ...(existing ?? {}), ...tpl, id: existing?.id ?? tpl.id ?? newId(), partId: existing?.partId ?? d.currentPartId },
          existing,
          existing ? 'EDITED' : 'CREATED',
          changes,
        )
        commit({
          ...d,
          templates: existing
            ? d.templates.map((t) => (t.id === full.id ? full : t))
            : [...d.templates, full],
        })
      },

      // TASK(하위 포함) → 템플릿. 출처 템플릿이 있으면 그 템플릿의 새 버전으로 반영한다.
      saveTemplateFromTask(taskId, opts) {
        const d = get().data
        if (!d.currentPartId) return { ok: false, error: '파트를 먼저 선택하세요.' }
        const task = d.tasks.find((t) => t.id === taskId)
        if (!task) return { ok: false, error: 'TASK를 찾을 수 없습니다.' }
        const top = task.parentTaskId ? d.tasks.find((t) => t.id === task.parentTaskId) : task
        if (!top) return { ok: false, error: '상위 TASK를 찾을 수 없습니다.' }
        if (top.cycleType === 'SINGLE') {
          return { ok: false, error: '단일 업무는 템플릿으로 등록할 수 없습니다. 주기를 지정하세요.' }
        }
        const kids = d.tasks.filter((t) => t.parentTaskId === top.id)
        const children: TemplateChild[] = kids.map((c) => ({
          title: c.title,
          description: c.description,
          estimatedHours: c.actualHours ?? c.estimatedHours,
          checklist: c.checklist.map((i) => ({ text: i.text })),
          defaultAssigneeId: c.assigneeId,
        }))
        const draft: TemplateDraft = {
          cycleType: top.cycleType as Exclude<CycleType, 'SINGLE'>,
          title: opts?.title?.trim() || top.title,
          description: top.description,
          estimatedHours: children.length > 0
            ? children.reduce((s, c) => s + c.estimatedHours, 0)
            : (top.actualHours ?? top.estimatedHours),
          checklist: children.length > 0 ? [] : top.checklist.map((i) => ({ text: i.text })),
          children,
          defaultAssigneeId: top.assigneeId,
        }
        const source = !opts?.asNew && top.templateId
          ? d.templates.find((t) => t.id === top.templateId)
          : undefined
        const changes = diffTemplate(source, draft)
        if (source && changes.length === 1 && changes[0] === '변경 없음') {
          return { ok: true, templateId: source.id, version: source.version, created: false }
        }
        const full = withRevision(
          d,
          {
            ...(source ?? {}),
            ...draft,
            id: source?.id ?? newId(),
            partId: source?.partId ?? d.currentPartId,
            lastGeneratedPeriodKey: source?.lastGeneratedPeriodKey,
          },
          source,
          source ? 'REFINED_FROM_TASK' : 'IMPORTED_FROM_TASK',
          changes,
          top.id,
        )
        commit({
          ...d,
          templates: source
            ? d.templates.map((t) => (t.id === full.id ? full : t))
            : [...d.templates, full],
          // 새로 만든 템플릿이면 TASK에 출처를 연결해 다음 완료 때 갱신으로 이어지게 한다
          tasks: source ? d.tasks : d.tasks.map((t) =>
            t.id === top.id || t.parentTaskId === top.id ? { ...t, templateId: full.id } : t),
        })
        return { ok: true, templateId: full.id, version: full.version, created: !source }
      },

      deleteTemplate(id) {
        const d = get().data
        commit({ ...d, templates: d.templates.filter((t) => t.id !== id) })
      },

      // ── 개선 요청 게시판 (파트장 전용 제한은 TASK처럼 스토어·UI 계층에서 지킨다)
      createFeedback(input) {
        const d = get().data
        const me = d.members.find((m) => m.id === d.loggedInMemberId)
        if (!me) return { ok: false, error: '로그인이 필요합니다.' }
        if (!input.title.trim()) return { ok: false, error: '제목을 입력하세요.' }
        if (!input.body.trim()) return { ok: false, error: '내용을 입력하세요.' }
        const id = newId()
        const post: FeedbackPost = {
          id, partId: me.partId, category: input.category,
          title: input.title.trim(), body: input.body.trim(),
          status: 'REQUESTED', authorId: me.id, authorName: me.name,
          replies: [], createdAt: nowISO(), updatedAt: nowISO(),
        }
        commit({ ...d, feedback: [...d.feedback, post] })
        return { ok: true, id }
      },

      updateFeedback(postId, patch) {
        const d = get().data
        const me = d.members.find((m) => m.id === d.loggedInMemberId)
        const post = d.feedback.find((f) => f.id === postId)
        if (!post) return { ok: false, error: '글을 찾을 수 없습니다.' }
        const isAuthor = Boolean(me && post.authorId === me.id)
        const isLeader = me?.role === 'LEADER' && me.partId === post.partId
        if (!isAuthor && !isLeader) return { ok: false, error: '작성자 또는 파트장만 수정할 수 있습니다.' }
        const title = (patch.title ?? post.title).trim()
        const body = (patch.body ?? post.body).trim()
        if (!title) return { ok: false, error: '제목을 입력하세요.' }
        if (!body) return { ok: false, error: '내용을 입력하세요.' }
        commit({
          ...d,
          feedback: d.feedback.map((f) => (f.id === postId
            ? { ...f, category: patch.category ?? f.category, title, body, editedAt: nowISO(), updatedAt: nowISO() }
            : f)),
        })
        return { ok: true }
      },

      addFeedbackReply(postId, body) {
        const d = get().data
        const me = d.members.find((m) => m.id === d.loggedInMemberId)
        if (!me) return { ok: false, error: '로그인이 필요합니다.' }
        if (!body.trim()) return { ok: false, error: '답글 내용을 입력하세요.' }
        if (!d.feedback.some((f) => f.id === postId)) return { ok: false, error: '글을 찾을 수 없습니다.' }
        const reply: FeedbackReply = {
          id: newId(), authorId: me.id, authorName: me.name, body: body.trim(), createdAt: nowISO(),
        }
        commit({
          ...d,
          feedback: d.feedback.map((f) =>
            (f.id === postId ? { ...f, replies: [...f.replies, reply], updatedAt: nowISO() } : f)),
        })
        return { ok: true }
      },

      updateFeedbackReply(postId, replyId, body) {
        const d = get().data
        const me = d.members.find((m) => m.id === d.loggedInMemberId)
        const post = d.feedback.find((f) => f.id === postId)
        const reply = post?.replies.find((r) => r.id === replyId)
        if (!post || !reply) return { ok: false, error: '답글을 찾을 수 없습니다.' }
        const isAuthor = Boolean(me && reply.authorId === me.id)
        const isLeader = me?.role === 'LEADER' && me.partId === post.partId
        if (!isAuthor && !isLeader) return { ok: false, error: '작성자 또는 파트장만 수정할 수 있습니다.' }
        if (!body.trim()) return { ok: false, error: '답글 내용을 입력하세요.' }
        commit({
          ...d,
          feedback: d.feedback.map((f) => (f.id === postId
            ? {
              ...f,
              replies: f.replies.map((r) => (r.id === replyId
                ? { ...r, body: body.trim(), editedAt: nowISO() }
                : r)),
              updatedAt: nowISO(),
            }
            : f)),
        })
        return { ok: true }
      },

      setFeedbackStatus(postId, status) {
        const d = get().data
        const me = d.members.find((m) => m.id === d.loggedInMemberId)
        const post = d.feedback.find((f) => f.id === postId)
        if (!post) return { ok: false, error: '글을 찾을 수 없습니다.' }
        if (me?.role !== 'LEADER' || me.partId !== post.partId) {
          return { ok: false, error: '상태는 파트장만 변경할 수 있습니다.' }
        }
        commit({
          ...d,
          feedback: d.feedback.map((f) => (f.id === postId ? { ...f, status, updatedAt: nowISO() } : f)),
        })
        return { ok: true }
      },

      deleteFeedback(postId) {
        const d = get().data
        const me = d.members.find((m) => m.id === d.loggedInMemberId)
        const post = d.feedback.find((f) => f.id === postId)
        if (!post) return { ok: false, error: '글을 찾을 수 없습니다.' }
        const isAuthor = Boolean(me && post.authorId === me.id)
        const isLeader = me?.role === 'LEADER' && me.partId === post.partId
        if (!isAuthor && !isLeader) return { ok: false, error: '작성자 또는 파트장만 삭제할 수 있습니다.' }
        commit({ ...d, feedback: d.feedback.filter((f) => f.id !== postId) })
        return { ok: true }
      },

      deleteFeedbackReply(postId, replyId) {
        const d = get().data
        const me = d.members.find((m) => m.id === d.loggedInMemberId)
        const post = d.feedback.find((f) => f.id === postId)
        const reply = post?.replies.find((r) => r.id === replyId)
        if (!post || !reply) return { ok: false, error: '답글을 찾을 수 없습니다.' }
        const isAuthor = Boolean(me && reply.authorId === me.id)
        const isLeader = me?.role === 'LEADER' && me.partId === post.partId
        if (!isAuthor && !isLeader) return { ok: false, error: '작성자 또는 파트장만 삭제할 수 있습니다.' }
        commit({
          ...d,
          feedback: d.feedback.map((f) =>
            (f.id === postId ? { ...f, replies: f.replies.filter((r) => r.id !== replyId), updatedAt: nowISO() } : f)),
        })
        return { ok: true }
      },

      exportData() {
        return exportJson(get().data)
      },

      importData(text) {
        // 이관 안전 병합 — 계정(구성원·비밀번호)·파트·로그인 상태는 절대 덮지 않는다.
        // 다른 서버의 백업을 붙여넣어 파트장이 잠기는 사고를 구조적으로 막는다.
        try {
          const incoming = importJson(text)
          const cur = get().data
          // 빈(또는 깨진) 상태의 복구는 전체 반영 — 지킬 계정이 없다
          if (cur.parts.length === 0) {
            set({ loadError: false })
            commit(incoming)
            return { ok: true }
          }
          const partId = cur.currentPartId ?? cur.parts[0].id

          // 담당자는 이름으로 잇는다 (공백 차이 무시) — 못 찾으면 미배정
          const squash = (x: string) => x.replace(/\s+/g, '')
          const nameOf = new Map(incoming.members.map((m) => [m.id, m.name]))
          const byName = new Map(
            cur.members.filter((m) => m.partId === partId).map((m) => [squash(m.name), m.id]))
          const mapMember = (id?: ID): ID | undefined =>
            id ? byName.get(squash(nameOf.get(id) ?? '')) : undefined

          // 같은 id는 갱신, 없으면 추가 — 기존 서버 데이터는 지우지 않는다
          const upsert = <T extends { id: ID }>(base: T[], add: T[]): T[] => {
            const map = new Map(base.map((x) => [x.id, x]))
            for (const x of add) map.set(x.id, x)
            return [...map.values()]
          }

          const tasks = incoming.tasks.map((t) => ({
            ...t, partId, assigneeId: mapMember(t.assigneeId),
          }))
          const templates = incoming.templates.map((t) => ({
            ...t, partId,
            defaultAssigneeId: mapMember(t.defaultAssigneeId),
            children: t.children.map((c) => ({ ...c, defaultAssigneeId: mapMember(c.defaultAssigneeId) })),
          }))
          const capacityOverrides = incoming.capacityOverrides
            .map((c) => ({ ...c, partId, memberId: mapMember(c.memberId) }))
            .filter((c): c is typeof c & { memberId: ID } => Boolean(c.memberId))
          const feedback = incoming.feedback.map((f) => ({
            ...f, partId, authorId: mapMember(f.authorId),
            replies: f.replies.map((r) => ({ ...r, authorId: mapMember(r.authorId) })),
          }))
          // 설정은 보존하되, 현재 파트에 없는 속성·기본 양식만 승계 (TASK 속성 배지 유실 방지)
          const inSet = incoming.settings[0]
          const settings = cur.settings.map((st) => (st.partId === partId ? {
            ...st,
            customFields: st.customFields.length === 0 && (inSet?.customFields?.length ?? 0) > 0
              ? inSet.customFields : st.customFields,
            taskDescriptionTemplate: st.taskDescriptionTemplate ?? inSet?.taskDescriptionTemplate,
          } : st))

          set({ loadError: false })
          commit({
            ...cur,
            settings,
            tasks: upsert(cur.tasks, tasks),
            templates: upsert(cur.templates, templates),
            capacityOverrides: upsert(cur.capacityOverrides, capacityOverrides),
            feedback: upsert(cur.feedback, feedback),
          })
          return { ok: true }
        } catch {
          return { ok: false, error: 'JSON 형식이 올바르지 않습니다.' }
        }
      },
    }
  })
}

// 서버 전용: 시작 저장소는 메모리 — Bootstrap이 서버 연결 후 RemoteRepository로 교체한다
export const useAppStore = createAppStore(new MemoryRepository())
