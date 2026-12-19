import { describe, expect, it } from 'vitest'
import { applyDrafts, buildExportRows, bulkHeaders, mergeChecklistTexts, parseBulkRows, type BulkContext, type BulkCreateInput, type BulkTaskDraft } from './bulkImport'

const CYCLE_LABELS = {
  SINGLE: '단일', DAILY: '매일', WEEKLY: '매주', MONTHLY: '매월',
  QUARTERLY: '분기', SEMI_ANNUAL: '반기', ANNUAL: '매년', ONGOING: '상시',
} as const

const CTX: BulkContext = {
  members: [
    { id: 'm1', name: '박대리', employeeNo: '100002' },
    { id: 'm2', name: '최사원', employeeNo: '100003' },
  ],
  cycleLabels: CYCLE_LABELS,
  customFields: [
    { id: 'f1', name: '업무구분', options: [{ id: 'o1', label: '정기' }, { id: 'o2', label: '프로젝트' }] },
  ],
}

const row = (over: Record<string, unknown>) => ({
  제목: '데이터 추출', 담당자: '박대리', 시작일: '2026-12-14', 마감일: '2026-12-15',
  예상공수: 4, 업무주기: '단일', 상위TASK제목: '', 체크리스트: '', 상세내용: '',
  ...over,
})

describe('parseBulkRows — 기본 변환', () => {
  it('정상 행을 등록 초안으로 바꾼다', () => {
    const { drafts, errors } = parseBulkRows([row({ 체크리스트: '권한 신청; 쿼리 작성', 상세내용: '# 메모' })], CTX)
    expect(errors).toHaveLength(0)
    expect(drafts[0]).toMatchObject({
      rowNo: 2, title: '데이터 추출', assigneeId: 'm1',
      startDate: '2026-12-14', endDate: '2026-12-15',
      estimatedHours: 4, cycleType: 'SINGLE',
      checklist: ['권한 신청', '쿼리 작성'], description: '# 메모',
    })
  })

  it('제목이 없으면 오류', () => {
    const { drafts, errors } = parseBulkRows([row({ 제목: ' ' })], CTX)
    expect(drafts).toHaveLength(0)
    expect(errors[0]).toMatchObject({ rowNo: 2 })
    expect(errors[0].message).toContain('제목')
  })

  it('날짜는 Date 객체·구분자 변형도 받아들이고, 마감일이 없으면 시작일과 같게', () => {
    const { drafts } = parseBulkRows([
      row({ 시작일: new Date(2026, 11, 14), 마감일: '' }),
      row({ 제목: '둘째', 시작일: '2026.12.16', 마감일: '2026/12/17' }),
    ], CTX)
    expect(drafts[0]).toMatchObject({ startDate: '2026-12-14', endDate: '2026-12-14' })
    expect(drafts[1]).toMatchObject({ startDate: '2026-12-16', endDate: '2026-12-17' })
  })

  it('마감일이 시작일보다 빠르면 오류', () => {
    const { errors } = parseBulkRows([row({ 마감일: '2026-12-10' })], CTX)
    expect(errors[0].message).toContain('마감일')
  })

  it('담당자는 이름 또는 사번으로 찾고, 공백 차이는 무시한다', () => {
    const ok = parseBulkRows([row({ 담당자: '100003' })], CTX)
    expect(ok.drafts[0].assigneeId).toBe('m2')
    const spaced = parseBulkRows([row({ 담당자: '박 대리' })], CTX)
    expect(spaced.drafts[0].assigneeId).toBe('m1')
  })

  it('모르는 담당자 이름은 행을 버리지 않고 미배정 + 경고로 받아들인다 (서버 이관 대비)', () => {
    const { drafts, errors, warnings } = parseBulkRows([row({ 담당자: '김없음' })], CTX)
    expect(errors).toHaveLength(0)
    expect(drafts).toHaveLength(1)
    expect(drafts[0].assigneeId).toBeUndefined()
    expect(warnings[0].message).toContain('김없음')
  })

  it('하위 행의 담당자를 못 찾으면 그 행만 오류 (하위는 담당자 필수)', () => {
    const { errors } = parseBulkRows([
      row({ 제목: '월 결산', 담당자: '' }),
      row({ 제목: '정산서', 담당자: '김없음', 상위TASK제목: '월 결산' }),
    ], CTX)
    expect(errors).toHaveLength(1)
    expect(errors[0].message).toContain('담당자')
  })

  it('담당자가 비면 미배정으로 두고 경고만 남긴다', () => {
    const { drafts, errors, warnings } = parseBulkRows([row({ 담당자: '' })], CTX)
    expect(errors).toHaveLength(0)
    expect(drafts[0].assigneeId).toBeUndefined()
    expect(warnings[0].message).toContain('미배정')
  })

  it('업무주기는 라벨로 받고, 비면 단일, 모르는 값은 오류', () => {
    expect(parseBulkRows([row({ 업무주기: '매주' })], CTX).drafts[0].cycleType).toBe('WEEKLY')
    expect(parseBulkRows([row({ 업무주기: '' })], CTX).drafts[0].cycleType).toBe('SINGLE')
    expect(parseBulkRows([row({ 업무주기: '격주' })], CTX).errors[0].message).toContain('업무주기')
  })

  it('예상공수가 비거나 0이면 1h로 두고 경고', () => {
    const { drafts, warnings } = parseBulkRows([row({ 예상공수: '' })], CTX)
    expect(drafts[0].estimatedHours).toBe(1)
    expect(warnings.some((w) => w.message.includes('공수'))).toBe(true)
  })
})

describe('parseBulkRows — 상위/하위 구성', () => {
  it('상위TASK제목이 파일 안의 다른 행을 가리키면 하위로 연결된다', () => {
    const { drafts, errors } = parseBulkRows([
      row({ 제목: '월 결산', 담당자: '' }),
      row({ 제목: '정산서 작성', 상위TASK제목: '월 결산' }),
    ], CTX)
    expect(errors).toHaveLength(0)
    expect(drafts[1].parentTitle).toBe('월 결산')
  })

  it('파일 안에 없는 상위 제목이면 오류', () => {
    const { errors } = parseBulkRows([row({ 상위TASK제목: '없는 상위' })], CTX)
    expect(errors[0].message).toContain('상위')
  })

  it('하위 행에 담당자가 없으면 오류 (하위는 담당자 필수)', () => {
    const { errors } = parseBulkRows([
      row({ 제목: '월 결산', 담당자: '' }),
      row({ 제목: '정산서 작성', 담당자: '', 상위TASK제목: '월 결산' }),
    ], CTX)
    expect(errors[0].message).toContain('담당자')
  })
})

function io(over: Partial<Parameters<typeof applyDrafts>[1]> = {}) {
  const created: BulkCreateInput[] = []
  const updated: Array<{ id: string; draft: BulkTaskDraft }> = []
  let n = 0
  return {
    created, updated,
    api: {
      create: (input: BulkCreateInput) => { created.push(input); n += 1; return { ok: true as const, id: `id${n}` } },
      update: (id: string, draft: BulkTaskDraft) => { updated.push({ id, draft }); return { ok: true as const } },
      existingIds: new Set<string>(),
      ...over,
    },
  }
}

describe('applyDrafts — 신규는 상위 먼저 만들고 하위를 잇는다', () => {
  it('상위→하위 순서로 생성하며 parentTaskId를 연결한다', () => {
    const h = io()
    const { drafts } = parseBulkRows([
      row({ 제목: '정산서 작성', 상위TASK제목: '월 결산' }),
      row({ 제목: '월 결산', 담당자: '' }),
    ], CTX)
    const result = applyDrafts(drafts, h.api)
    expect(result.created).toBe(2)
    expect(result.failures).toHaveLength(0)
    expect(h.created[0].title).toBe('월 결산') // 상위 먼저
    expect(h.created[1]).toMatchObject({ title: '정산서 작성', parentTaskId: 'id1' })
  })

  it('생성 실패는 행 번호와 함께 모아 알려준다', () => {
    const h = io({
      create: (input: BulkCreateInput) =>
        input.title === '실패' ? { ok: false as const, error: '기간 오류' } : { ok: true as const, id: 'x' },
    })
    const { drafts } = parseBulkRows([row({}), row({ 제목: '실패' })], CTX)
    const result = applyDrafts(drafts, h.api)
    expect(result.created).toBe(1)
    expect(result.failures[0]).toMatchObject({ rowNo: 3, message: '기간 오류' })
  })
})

describe('applyDrafts — TASK ID가 있으면 갱신 (중복 등록 방지)', () => {
  it('내려받은 행을 다시 올리면 새로 만들지 않고 갱신한다', () => {
    const h = io({ existingIds: new Set(['t-ex']) })
    const { drafts } = parseBulkRows([row({ 'TASK ID': 't-ex', 제목: '데이터 추출 v2' })], CTX)
    const result = applyDrafts(drafts, h.api)
    expect(result.created).toBe(0)
    expect(result.updated).toBe(1)
    expect(h.created).toHaveLength(0)
    expect(h.updated[0].id).toBe('t-ex')
    expect(h.updated[0].draft.title).toBe('데이터 추출 v2')
  })

  it('모르는 TASK ID는 실패로 알린다 (삭제된 TASK 부활 방지)', () => {
    const h = io()
    const { drafts } = parseBulkRows([row({ 'TASK ID': 'ghost' })], CTX)
    const result = applyDrafts(drafts, h.api)
    expect(result.updated).toBe(0)
    expect(result.failures[0].message).toContain('TASK ID')
  })

  it('신규 하위가 TASK ID 있는 상위 행을 가리키면 그 ID로 바로 잇는다', () => {
    const h = io({ existingIds: new Set(['p1']) })
    const { drafts } = parseBulkRows([
      row({ 'TASK ID': 'p1', 제목: '월 결산', 담당자: '' }),
      row({ 제목: '새 하위', 상위TASK제목: '월 결산' }),
    ], CTX)
    const result = applyDrafts(drafts, h.api)
    expect(result.updated).toBe(1)
    expect(result.created).toBe(1)
    expect(h.created[0]).toMatchObject({ title: '새 하위', parentTaskId: 'p1' })
  })
})

describe('buildExportRows — 현재 TASK를 양식과 같은 열로 내보낸다', () => {
  const tasks = [
    { id: 'p1', title: '월 결산', assigneeId: undefined, parentTaskId: undefined, cycleType: 'MONTHLY',
      startDate: '2026-12-14', endDate: '2026-12-18', estimatedHours: 8, checklist: [], description: '상위 설명' },
    { id: 'c1', title: '정산서 작성', assigneeId: 'm1', parentTaskId: 'p1', cycleType: 'MONTHLY',
      startDate: '2026-12-14', endDate: '2026-12-16', estimatedHours: 4,
      checklist: [{ id: 'k1', text: '전표 마감', done: true }, { id: 'k2', text: '초안', done: false }], description: undefined },
    { id: 's1', title: '단건 보고', assigneeId: 'm2', parentTaskId: undefined, cycleType: 'SINGLE',
      startDate: '2026-12-15', endDate: '2026-12-15', estimatedHours: 2, checklist: [], description: undefined },
  ]
  it('상위 다음에 하위가 오고, 담당자 이름·주기 라벨·상위 제목·TASK ID가 실린다', () => {
    const rows = buildExportRows(tasks as never, CTX)
    expect(rows[0]).toMatchObject({ 'TASK ID': 'p1', 제목: '월 결산', 담당자: '', 업무주기: '매월', 상위TASK제목: '' })
    expect(rows[1]).toMatchObject({ 'TASK ID': 'c1', 담당자: '박대리', 상위TASK제목: '월 결산', 체크리스트: '전표 마감; 초안' })
    expect(rows[2]).toMatchObject({ 'TASK ID': 's1', 담당자: '최사원', 업무주기: '단일' })
  })
})

describe('mergeChecklistTexts — 갱신 시 완료 체크 보존', () => {
  it('같은 문구는 done을 유지하고, 새 문구는 추가, 빠진 문구는 제거', () => {
    const existing = [
      { id: 'a', text: '전표 마감', done: true },
      { id: 'b', text: '없어질 항목', done: false },
    ]
    const merged = mergeChecklistTexts(existing, ['전표 마감', '새 항목'], () => 'new-id')
    expect(merged).toEqual([
      { id: 'a', text: '전표 마감', done: true },
      { id: 'new-id', text: '새 항목', done: false },
    ])
  })
})


describe('TASK 속성(커스텀 필드) 열', () => {
  it('속성 열은 옵션 라벨로 읽어 optionId로 바꾼다', () => {
    const { drafts, errors } = parseBulkRows([row({ 업무구분: '정기' })], CTX)
    expect(errors).toHaveLength(0)
    expect(drafts[0].customFields).toEqual({ f1: 'o1' })
  })

  it('모르는 옵션이면 가능한 값과 함께 오류', () => {
    const { errors } = parseBulkRows([row({ 업무구분: '수시' })], CTX)
    expect(errors[0].message).toContain('업무구분')
    expect(errors[0].message).toContain('정기')
  })

  it('비운 속성 칸은 속성 없음으로 처리한다 (갱신 시 제거 가능)', () => {
    const { drafts } = parseBulkRows([row({ 업무구분: '' })], CTX)
    expect(drafts[0].customFields).toEqual({})
  })

  it('양식 머리글에 속성 열이 업무주기 다음에 들어간다', () => {
    const headers = bulkHeaders(CTX.customFields)
    const i = headers.indexOf('업무주기')
    expect(headers[i + 1]).toBe('업무구분')
    expect(headers[i + 2]).toBe('상위TASK제목')
  })

  it('내려받기 행에도 속성이 라벨로 실린다', () => {
    const tasks = [{
      id: 't1', title: '정기 추출', assigneeId: 'm1', parentTaskId: undefined, cycleType: 'WEEKLY',
      startDate: '2026-12-14', endDate: '2026-12-15', estimatedHours: 2, checklist: [],
      description: undefined, customFields: { f1: 'o2' },
    }]
    const rows = buildExportRows(tasks as never, CTX)
    expect(rows[0]['업무구분']).toBe('프로젝트')
  })

  it('applyDrafts의 신규 생성 입력에 customFields가 실린다', () => {
    const h = io()
    const { drafts } = parseBulkRows([row({ 업무구분: '정기' })], CTX)
    applyDrafts(drafts, h.api)
    expect(h.created[0].customFields).toEqual({ f1: 'o1' })
  })
})
