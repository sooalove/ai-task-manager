import { format } from 'date-fns'
import { create } from 'zustand'
import type { AppData, Repository } from '../data/repository'
import { CorruptDataError, defaultSettings, emptyData } from '../data/repository'
import { exportJson, importJson, LocalStorageRepository } from '../data/localStorageRepository'
import { hashPassword } from '../data/auth'
import { makeSeed } from '../data/seed'
import { leafProgress } from '../domain/progress'
import { instantiateTemplate, nextPeriod, refineTemplate, type Period, seriesOccurrences } from '../domain/recurrence'
import { divideHours, splitPeriod } from '../domain/effort'
import { validateFieldDef } from '../domain/customFields'
import type {
  CapacityLabel, ChecklistItem, CustomField, CycleType, ID, Member,
  PartSettings, RecurrenceRule, Task, TaskStatus, TaskTemplate,
} from '../types'

export interface TaskInput {
  title: string
  description?: string
  prerequisites?: string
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
}

export type ActionResult = { ok: true } | { ok: false; error: string }
export type CreateResult = { ok: true; id: ID } | { ok: false; error: string }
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
  addMember(name: string, role: Member['role']): void
  removeMember(id: ID): void
  updateSettings(patch: Partial<PartSettings>): void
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
  setProgress(taskId: ID, progress: number): void
  setStatus(taskId: ID, status: TaskStatus): void
  completeTask(taskId: ID, actualHours?: number): { canRefineTemplate: boolean }
  refineTemplateFrom(taskId: ID): void
  generateNextPeriods(templateIds: ID[], todayISO: string): GenResult[]
  setCapacity(memberId: ID, date: string, availableHours: number, label: CapacityLabel): void
  clearCapacity(memberId: ID, date: string): void
  saveTemplate(tpl: Omit<TaskTemplate, 'id' | 'partId' | 'updatedAt'> & { id?: ID }): void
  deleteTemplate(id: ID): void
  exportData(): string
  importData(text: string): ActionResult
}

export function createAppStore(repo: Repository, todayForSeed?: string) {
  const nowISO = () => new Date().toISOString()
  const newId = () => crypto.randomUUID()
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

      addMember(name, role) {
        const d = get().data
        if (!d.currentPartId) return
        commit({
          ...d,
          members: [...d.members, { id: newId(), partId: d.currentPartId, name, role }],
        })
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
          description: input.description, prerequisites: input.prerequisites,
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
          prerequisites: t.prerequisites,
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
              checklist: [],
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
          prerequisites: 'prerequisites' in patch ? patch.prerequisites : prev.prerequisites,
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
        if (!before) return { canRefineTemplate: false }
        mapTask(taskId, (t) => ({
          ...t,
          status: 'DONE',
          progress: 100,
          actualHours: actualHours ?? t.actualHours,
          checklist: t.checklist.map((c) => ({ ...c, done: true })),
        }))
        const d = get().data
        const topId = before.parentTaskId ?? before.id
        const top = d.tasks.find((x) => x.id === topId)
        if (!top) return { canRefineTemplate: false }
        const siblings = d.tasks.filter((x) => x.parentTaskId === topId)
        const allDone = siblings.length === 0
          ? d.tasks.find((x) => x.id === topId)?.status === 'DONE'
          : siblings.every((s) => s.status === 'DONE')
        const canRefineTemplate = Boolean(
          top.templateId &&
          top.cycleType !== 'SINGLE' &&
          allDone &&
          d.templates.some((tp) => tp.id === top.templateId),
        )
        return { canRefineTemplate }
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
        commit({
          ...d,
          templates: d.templates.map((tp) =>
            tp.id === tpl.id ? refineTemplate(tpl, top, children, nowISO()) : tp),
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
        const full: TaskTemplate = {
          ...(existing ?? { id: newId(), partId: d.currentPartId }),
          ...tpl,
          id: existing?.id ?? tpl.id ?? newId(),
          partId: existing?.partId ?? d.currentPartId,
          updatedAt: nowISO(),
        }
        commit({
          ...d,
          templates: existing
            ? d.templates.map((t) => (t.id === full.id ? full : t))
            : [...d.templates, full],
        })
      },

      deleteTemplate(id) {
        const d = get().data
        commit({ ...d, templates: d.templates.filter((t) => t.id !== id) })
      },

      exportData() {
        return exportJson(get().data)
      },

      importData(text) {
        try {
          const data = importJson(text)
          set({ loadError: false })
          commit(data)
          return { ok: true }
        } catch {
          return { ok: false, error: 'JSON 형식이 올바르지 않습니다.' }
        }
      },
    }
  })
}

export const useAppStore = createAppStore(new LocalStorageRepository(window.localStorage))
