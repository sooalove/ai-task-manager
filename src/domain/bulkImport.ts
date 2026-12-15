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
}

export interface BulkTaskDraft {
  rowNo: number
  title: string
  assigneeId?: ID
  startDate: string
  endDate: string
  estimatedHours: number
  cycleType: CycleType
  parentTitle?: string
  checklist: string[]
  description?: string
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

    const startDate = toDateISO(r['시작일'])
    if (!startDate) { fail('시작일이 없거나 형식이 잘못됐습니다 (예: 2026-12-14).'); return }
    let endDate = toDateISO(r['마감일'])
    if (endDate === null) { fail('마감일 형식이 잘못됐습니다 (예: 2026-12-15).'); return }
    if (!endDate) endDate = startDate
    if (endDate < startDate) { fail('마감일이 시작일보다 빠릅니다.'); return }

    const assigneeRaw = String(r['담당자'] ?? '').trim()
    let assigneeId: ID | undefined
    if (assigneeRaw) {
      const member = ctx.members.find((m) => m.name === assigneeRaw || m.employeeNo === assigneeRaw)
      if (!member) { fail(`담당자를 찾을 수 없습니다: ${assigneeRaw} (이름 또는 사번 6자리)`); return }
      assigneeId = member.id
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
      if (!assigneeId) { fail('하위 TASK는 담당자가 필요합니다.'); return }
    }
    if (!assigneeId) warn('담당자가 없어 미배정으로 등록됩니다.')

    const checklist = String(r['체크리스트'] ?? '')
      .split(/[;\n]/)
      .map((t) => t.trim())
      .filter(Boolean)
    const description = String(r['상세내용'] ?? '').trim() || undefined

    drafts.push({ rowNo, title, assigneeId, startDate, endDate, estimatedHours, cycleType, parentTitle, checklist, description })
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
}

/** 초안을 실제 생성 — 상위(다른 행이 참조하는 제목)를 먼저 만들고 하위를 잇는다 */
export function createFromDrafts(
  drafts: BulkTaskDraft[],
  create: (input: BulkCreateInput) => { ok: true; id: ID } | { ok: false; error: string },
): { created: number; failures: RowNote[] } {
  const failures: RowNote[] = []
  let created = 0
  const idByTitle = new Map<string, ID>()
  const toInput = (d: BulkTaskDraft, parentTaskId?: ID): BulkCreateInput => ({
    title: d.title, cycleType: d.cycleType, assigneeId: d.assigneeId, parentTaskId,
    startDate: d.startDate, endDate: d.endDate, estimatedHours: d.estimatedHours,
    progress: 0, checklist: d.checklist.map((text) => ({ text })), description: d.description,
  })
  for (const d of drafts.filter((x) => !x.parentTitle)) {
    const r = create(toInput(d))
    if (r.ok) { created += 1; idByTitle.set(d.title, r.id) }
    else failures.push({ rowNo: d.rowNo, message: r.error })
  }
  for (const d of drafts.filter((x) => x.parentTitle)) {
    const parentId = idByTitle.get(d.parentTitle!)
    if (!parentId) { failures.push({ rowNo: d.rowNo, message: `상위 '${d.parentTitle}' 생성이 실패해 함께 건너뜁니다.` }); continue }
    const r = create(toInput(d, parentId))
    if (r.ok) created += 1
    else failures.push({ rowNo: d.rowNo, message: r.error })
  }
  return { created, failures }
}
