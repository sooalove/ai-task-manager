import type { CycleType, ID } from '../types'

/**
 * 엑셀 대량 등록 — 시트에서 읽은 행을 TASK 등록 초안으로 바꾼다.
 * 파일 읽기(xlsx)는 UI 경계의 일이고, 여기는 순수 변환·검증만 한다.
 */

export const BULK_HEADERS = [
  '제목', '담당자', '시작일', '마감일', '예상공수', '업무주기', '상위TASK제목', '체크리스트', '상세내용',
] as const

export interface BulkContext {
  members: Array<{ id: ID; name: string; employeeNo?: string }>
  /** 업무주기 라벨 (UI의 CYCLE_LABEL을 그대로 받는다 — 도메인은 UI를 모른다) */
  cycleLabels: Record<CycleType, string>
  /** 파트에 정의된 TASK 속성 — 속성마다 열 하나, 값은 옵션 라벨 */
  customFields?: Array<{ id: ID; name: string; options: Array<{ id: ID; label: string }> }>
}

const RESERVED = new Set<string>(['TASK ID', ...BULK_HEADERS])
/** 예약 머리글과 겹치는 속성 이름은 열로 쓰지 않는다 */
export const usableFields = (ctx: BulkContext) =>
  (ctx.customFields ?? []).filter((f) => !RESERVED.has(f.name))

/** 양식 머리글 — 속성 열은 업무주기 다음에 끼운다 */
export function bulkHeaders(customFields: BulkContext['customFields']): string[] {
  const names = usableFields({ customFields } as BulkContext).map((f) => f.name)
  const base = [...BULK_HEADERS] as string[]
  base.splice(base.indexOf('상위TASK제목'), 0, ...names)
  return base
}

export interface BulkTaskDraft {
  rowNo: number
  /** 내려받은 행의 원본 TASK — 있으면 신규가 아니라 갱신한다 (중복 등록 방지) */
  taskId?: ID
  title: string
  assigneeId?: ID
  startDate: string
  endDate: string
  estimatedHours: number
  cycleType: CycleType
  parentTitle?: string
  checklist: string[]
  description?: string
  /** 속성 id → 옵션 id. 속성이 정의된 파트에서는 빈 칸 = 속성 없음(빈 객체) */
  customFields?: Record<ID, ID>
}

export interface RowNote { rowNo: number; message: string }

export interface BulkParseResult {
  drafts: BulkTaskDraft[]
  errors: RowNote[]
  warnings: RowNote[]
}

const pad = (n: number) => String(n).padStart(2, '0')

/** 날짜 셀 정규화 — Excel Date 객체, 'YYYY-MM-DD'·'.'·'/' 구분자 허용 */
function toDateISO(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`
  }
  const s = String(v ?? '').trim()
  if (!s) return ''
  const m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/)
  if (!m) return null
  const iso = `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`
  return Number.isNaN(new Date(iso).getTime()) ? null : iso
}

export function parseBulkRows(rows: Array<Record<string, unknown>>, ctx: BulkContext): BulkParseResult {
  const drafts: BulkTaskDraft[] = []
  const errors: RowNote[] = []
  const warnings: RowNote[] = []
  const cycleByLabel = new Map(
    (Object.entries(ctx.cycleLabels) as Array<[CycleType, string]>).map(([k, label]) => [label, k]))
  const titles = rows.map((r) => String(r['제목'] ?? '').trim())

  rows.forEach((r, i) => {
    const rowNo = i + 2 // 1행은 머리글 — 엑셀에서 보는 행 번호로 알려준다
    const fail = (message: string) => errors.push({ rowNo, message })
    const warn = (message: string) => warnings.push({ rowNo, message })

    const title = titles[i]
    if (!title) { fail('제목이 비어 있습니다.'); return }
    const taskId = String(r['TASK ID'] ?? '').trim() || undefined

    const startDate = toDateISO(r['시작일'])
    if (!startDate) { fail('시작일이 없거나 형식이 잘못됐습니다 (예: 2026-12-14).'); return }
    let endDate = toDateISO(r['마감일'])
    if (endDate === null) { fail('마감일 형식이 잘못됐습니다 (예: 2026-12-15).'); return }
    if (!endDate) endDate = startDate
    if (endDate < startDate) { fail('마감일이 시작일보다 빠릅니다.'); return }

    const assigneeRaw = String(r['담당자'] ?? '').trim()
    const squash = (x: string) => x.replace(/\s+/g, '') // '박 대리'도 '박대리'로 — 공백 차이 무시
    let assigneeId: ID | undefined
    let assigneeMissing = false
    if (assigneeRaw) {
      const member = ctx.members.find((m) =>
        squash(m.name) === squash(assigneeRaw) || m.employeeNo === assigneeRaw)
      // 다른 서버에서 내려받은 파일 이관 대비: 모르는 이름이어도 행을 버리지 않는다
      if (member) assigneeId = member.id
      else assigneeMissing = true
    }

    const cycleRaw = String(r['업무주기'] ?? '').trim()
    const cycleType = cycleRaw ? cycleByLabel.get(cycleRaw) : 'SINGLE'
    if (!cycleType) {
      fail(`업무주기를 알 수 없습니다: ${cycleRaw} (${[...cycleByLabel.keys()].join('/')})`)
      return
    }

    const hoursRaw = String(r['예상공수'] ?? '').trim()
    let estimatedHours = Number(hoursRaw)
    if (!hoursRaw || Number.isNaN(estimatedHours) || estimatedHours <= 0) {
      estimatedHours = 1
      warn('예상공수가 없어 1h로 둡니다.')
    }

    const parentTitle = String(r['상위TASK제목'] ?? '').trim() || undefined
    if (parentTitle) {
      if (!titles.some((t, j) => j !== i && t === parentTitle)) {
        fail(`상위TASK제목 '${parentTitle}'이 파일 안에 없습니다. 상위 행도 함께 넣어 주세요.`)
        return
      }
      if (!assigneeId && !taskId) { fail('하위 TASK는 담당자가 필요합니다. (이름이 구성원과 일치하는지 확인)'); return }
    }
    if (assigneeMissing) warn(`담당자 '${assigneeRaw}'를 구성원에서 찾지 못해 미배정으로 둡니다. 설정 > 파트/구성원에서 이름을 확인하세요.`)
    else if (!assigneeId) warn('담당자가 없어 미배정으로 등록됩니다.')

    const checklist = String(r['체크리스트'] ?? '')
      .split(/[;\n]/)
      .map((t) => t.trim())
      .filter(Boolean)
    const description = String(r['상세내용'] ?? '').trim() || undefined

    const fields = usableFields(ctx)
    let customFields: Record<ID, ID> | undefined
    if (fields.length > 0) {
      customFields = {}
      for (const f of fields) {
        const label = String(r[f.name] ?? '').trim()
        if (!label) continue
        const opt = f.options.find((o) => o.label === label)
        if (!opt) {
          fail(`${f.name} 값을 알 수 없습니다: ${label} (${f.options.map((o) => o.label).join('/')})`)
          return
        }
        customFields[f.id] = opt.id
      }
    }

    drafts.push({ rowNo, taskId, title, assigneeId, startDate, endDate, estimatedHours, cycleType, parentTitle, checklist, description, customFields })
  })

  return { drafts, errors, warnings }
}

export interface BulkCreateInput {
  title: string
  cycleType: CycleType
  assigneeId?: ID
  parentTaskId?: ID
  startDate: string
  endDate: string
  estimatedHours: number
  progress: number
  checklist: Array<{ text: string }>
  description?: string
  customFields?: Record<ID, ID>
}

export interface ApplyIO {
  create: (input: BulkCreateInput) => { ok: true; id: ID } | { ok: false; error: string }
  /** TASK ID가 있는 행의 갱신 — 패치 구성(체크리스트 병합 등)은 호출자가 한다 */
  update: (id: ID, draft: BulkTaskDraft) => { ok: true } | { ok: false; error: string }
  /** 지금 존재하는 TASK id — 모르는 ID로는 갱신하지 않는다 (삭제된 TASK 부활 방지) */
  existingIds: Set<ID>
}

/**
 * 초안 적용 — TASK ID가 있으면 갱신, 없으면 신규.
 * 신규는 상위(다른 행이 참조하는 제목)를 먼저 만들고 하위를 잇는다.
 */
export function applyDrafts(
  drafts: BulkTaskDraft[],
  io: ApplyIO,
): { created: number; updated: number; failures: RowNote[] } {
  const failures: RowNote[] = []
  let created = 0
  let updated = 0
  const idByTitle = new Map<string, ID>()

  // 갱신 먼저 — 내려받은 상위 행의 ID가 신규 하위의 연결 대상이 된다
  for (const d of drafts.filter((x) => x.taskId)) {
    if (!io.existingIds.has(d.taskId!)) {
      failures.push({ rowNo: d.rowNo, message: `TASK ID '${d.taskId}'를 찾을 수 없습니다. 이미 삭제됐다면 ID 칸을 비워 신규로 등록하세요.` })
      continue
    }
    const r = io.update(d.taskId!, d)
    if (r.ok) { updated += 1; idByTitle.set(d.title, d.taskId!) }
    else failures.push({ rowNo: d.rowNo, message: r.error })
  }

  const toInput = (d: BulkTaskDraft, parentTaskId?: ID): BulkCreateInput => ({
    title: d.title, cycleType: d.cycleType, assigneeId: d.assigneeId, parentTaskId,
    startDate: d.startDate, endDate: d.endDate, estimatedHours: d.estimatedHours,
    progress: 0, checklist: d.checklist.map((text) => ({ text })), description: d.description,
    customFields: d.customFields,
  })
  const news = drafts.filter((x) => !x.taskId)
  for (const d of news.filter((x) => !x.parentTitle)) {
    const r = io.create(toInput(d))
    if (r.ok) { created += 1; idByTitle.set(d.title, r.id) }
    else failures.push({ rowNo: d.rowNo, message: r.error })
  }
  for (const d of news.filter((x) => x.parentTitle)) {
    const parentId = idByTitle.get(d.parentTitle!)
    if (!parentId) { failures.push({ rowNo: d.rowNo, message: `상위 '${d.parentTitle}' 생성이 실패해 함께 건너뜁니다.` }); continue }
    const r = io.create(toInput(d, parentId))
    if (r.ok) created += 1
    else failures.push({ rowNo: d.rowNo, message: r.error })
  }
  return { created, updated, failures }
}

export const EXPORT_HEADERS = ['TASK ID', ...BULK_HEADERS] as const

interface ExportableTask {
  id: ID
  title: string
  assigneeId?: ID
  parentTaskId?: ID
  cycleType: CycleType
  startDate: string
  endDate: string
  estimatedHours: number
  checklist: Array<{ text: string; done: boolean }>
  description?: string
  customFields?: Record<ID, ID>
}

/** 현재 TASK를 양식과 같은 열로 — 다시 올리면 TASK ID 기준으로 갱신된다 */
export function buildExportRows(tasks: ExportableTask[], ctx: BulkContext): Array<Record<string, string | number>> {
  const nameOf = (id?: ID) => ctx.members.find((m) => m.id === id)?.name ?? ''
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const fields = usableFields(ctx)
  const toRow = (t: ExportableTask): Record<string, string | number> => ({
    'TASK ID': t.id,
    제목: t.title,
    담당자: nameOf(t.assigneeId),
    시작일: t.startDate,
    마감일: t.endDate,
    예상공수: t.estimatedHours,
    업무주기: ctx.cycleLabels[t.cycleType] ?? '',
    ...Object.fromEntries(fields.map((f) => [
      f.name, f.options.find((o) => o.id === t.customFields?.[f.id])?.label ?? '',
    ])),
    상위TASK제목: t.parentTaskId ? byId.get(t.parentTaskId)?.title ?? '' : '',
    체크리스트: t.checklist.map((c) => c.text).join('; '),
    상세내용: t.description ?? '',
  })
  // 상위 바로 아래에 하위를 붙여 사람이 읽기 좋은 순서로
  const rows: Array<Record<string, string | number>> = []
  const children = (pid: ID) => tasks
    .filter((t) => t.parentTaskId === pid)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
  for (const t of tasks.filter((x) => !x.parentTaskId)) {
    rows.push(toRow(t))
    for (const c of children(t.id)) rows.push(toRow(c))
  }
  return rows
}

/** 갱신 시 체크리스트 병합 — 같은 문구는 완료 체크를 유지한다 */
export function mergeChecklistTexts(
  existing: Array<{ id: ID; text: string; done: boolean }>,
  texts: string[],
  makeId: () => ID,
): Array<{ id: ID; text: string; done: boolean }> {
  return texts.map((text) => {
    const kept = existing.find((c) => c.text === text)
    return kept ?? { id: makeId(), text, done: false }
  })
}
