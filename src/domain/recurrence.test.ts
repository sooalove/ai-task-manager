import { describe, expect, it } from 'vitest'
import type { Task, TaskTemplate } from '../types'
import type { WorkCalendar } from './dates'
import { instantiateTemplate, isSeriesLast, MAX_OCCURRENCES, nextPeriod, periodKeyLabel, refineTemplate, seriesEndNote, seriesOccurrences } from './recurrence'

const CAL: WorkCalendar = { workingWeekdays: [1, 2, 3, 4, 5], holidays: [] }

const TPL: TaskTemplate = {
  id: 'tpl1', partId: 'p', cycleType: 'WEEKLY', title: 'BI/DW 데이터 추출',
  prerequisites: 'DW 접근 권한', estimatedHours: 4,
  checklist: [{ text: '추출 쿼리 실행' }, { text: '결과 검증' }],
  children: [], defaultAssigneeId: 'm1', version: 1, history: [], updatedAt: '',
}

describe('nextPeriod', () => {
  it('SINGLE/ONGOING은 null', () => {
    expect(nextPeriod('SINGLE', '2026-12-04', CAL)).toBeNull()
    expect(nextPeriod('ONGOING', '2026-12-04', CAL)).toBeNull()
  })

  it('DAILY: 금요일 기준 다음 영업일은 월요일', () => {
    expect(nextPeriod('DAILY', '2026-12-11', CAL)).toEqual(
      { start: '2026-12-14', end: '2026-12-14', periodKey: '2026-12-14' })
  })

  it('WEEKLY: 2026-12-04(금, W49) 기준 → 다음 주 월~금, 키 2026-W50', () => {
    expect(nextPeriod('WEEKLY', '2026-12-04', CAL)).toEqual(
      { start: '2026-12-07', end: '2026-12-11', periodKey: '2026-W50' })
  })

  it('MONTHLY: 2026-12-10 기준 → 2027-01 첫 영업일 01-01(금)~마지막 영업일 01-29(금)', () => {
    expect(nextPeriod('MONTHLY', '2026-12-10', CAL)).toEqual(
      { start: '2027-01-01', end: '2027-01-29', periodKey: '2027-01' })
  })

  it('QUARTERLY / SEMI_ANNUAL / ANNUAL 키 형식', () => {
    expect(nextPeriod('QUARTERLY', '2026-12-10', CAL)?.periodKey).toBe('2027-Q1')
    expect(nextPeriod('SEMI_ANNUAL', '2026-12-10', CAL)?.periodKey).toBe('2027-H1')
    expect(nextPeriod('SEMI_ANNUAL', '2026-03-10', CAL)?.periodKey).toBe('2026-H2')
    expect(nextPeriod('ANNUAL', '2026-12-10', CAL)?.periodKey).toBe('2027')
  })
})

describe('instantiateTemplate', () => {
  let n = 0
  const idGen = () => `id${++n}`

  it('단일 템플릿 → 체크리스트 미체크 상태의 TODO TASK', () => {
    const { parent, children } = instantiateTemplate(
      TPL, { start: '2026-12-07', end: '2026-12-11', periodKey: '2026-W50' }, idGen, 'now')
    expect(children).toHaveLength(0)
    expect(parent).toMatchObject({
      partId: 'p', templateId: 'tpl1', cycleType: 'WEEKLY', title: 'BI/DW 데이터 추출',
      assigneeId: 'm1', startDate: '2026-12-07', endDate: '2026-12-11',
      status: 'TODO', estimatedHours: 4, progress: 0,
    })
    expect(parent.checklist.map((c) => c.done)).toEqual([false, false])
  })

  it('하위 템플릿 → 상위+하위 생성, 상위 공수는 하위 합', () => {
    const tpl: TaskTemplate = {
      ...TPL, children: [
        { title: '계획서 작성', estimatedHours: 4, checklist: [] },
        { title: '운영 배포', estimatedHours: 6, checklist: [{ text: '모니터링' }], defaultAssigneeId: 'm2' },
      ],
    }
    const { parent, children } = instantiateTemplate(
      tpl, { start: '2026-12-07', end: '2026-12-11', periodKey: '2026-W50' }, idGen, 'now')
    expect(children).toHaveLength(2)
    expect(parent.estimatedHours).toBe(10)
    expect(parent.checklist).toEqual([]) // 하위가 있으면 상위 체크리스트는 비움
    expect(children[0].parentTaskId).toBe(parent.id)
    expect(children[0].assigneeId).toBe('m1') // 하위 기본 담당자 없으면 템플릿 기본값
    expect(children[1].assigneeId).toBe('m2')
    expect(children[1].checklist[0]).toMatchObject({ text: '모니터링', done: false })
  })
})

describe('refineTemplate', () => {
  const mkDone = (partial: Partial<Task>): Task => ({
    id: 't', partId: 'p', cycleType: 'WEEKLY', title: 'BI/DW 데이터 추출',
    startDate: '2026-12-07', endDate: '2026-12-11', status: 'DONE',
    estimatedHours: 4, progress: 100, checklist: [], createdAt: '', updatedAt: '',
    ...partial,
  })

  it('단일: 실제 공수 1h→3h 반영, 체크리스트·필요사항 갱신 (스펙 §4.5)', () => {
    const done = mkDone({
      estimatedHours: 1, actualHours: 3, prerequisites: 'DW 권한 + 신규 테이블 권한',
      checklist: [{ id: 'a', text: '추출 쿼리 실행', done: true }, { id: 'b', text: '신규: 결과 공유', done: true }],
    })
    const refined = refineTemplate(TPL, done, [], 'now2')
    expect(refined.estimatedHours).toBe(3)
    expect(refined.prerequisites).toBe('DW 권한 + 신규 테이블 권한')
    expect(refined.checklist).toEqual([{ text: '추출 쿼리 실행' }, { text: '신규: 결과 공유' }])
    expect(refined.updatedAt).toBe('now2')
  })

  it('하위 있는 템플릿: 제목 매칭으로 하위 실제 공수 반영, 상위 공수는 합계', () => {
    const tpl: TaskTemplate = {
      ...TPL, children: [
        { title: '계획서 작성', estimatedHours: 4, checklist: [] },
        { title: '운영 배포', estimatedHours: 6, checklist: [] },
      ],
    }
    const parent = mkDone({ id: 'P' })
    const kids = [
      mkDone({ id: 'A', parentTaskId: 'P', title: '계획서 작성', estimatedHours: 4, actualHours: 5 }),
      mkDone({ id: 'B', parentTaskId: 'P', title: '운영 배포', estimatedHours: 6 }), // actual 없음 → 유지
    ]
    const refined = refineTemplate(tpl, parent, kids, 'now2')
    expect(refined.children[0].estimatedHours).toBe(5)
    expect(refined.children[1].estimatedHours).toBe(6)
    expect(refined.estimatedHours).toBe(11)
  })
})

describe('seriesOccurrences — 구글 캘린더식 반복', () => {
  it('WEEKLY 매 2주, 다음 3회: 같은 구간이 14일 간격으로 이동', () => {
    // 2026-12-07(월) ~ 12-11(금), 5일 구간
    const out = seriesOccurrences('WEEKLY', { interval: 2, end: { type: 'COUNT', count: 3 } },
      '2026-12-07', '2026-12-11', CAL)
    expect(out).toEqual([
      { start: '2026-12-07', end: '2026-12-11' },
      { start: '2026-12-21', end: '2026-12-25' },
      { start: '2027-01-04', end: '2027-01-08' },
    ])
  })

  it('WEEKLY 반복 요일 화·목: 주마다 선택 요일에 1일씩, 시작일 이전은 제외', () => {
    // 시작 2026-12-07(월), 하루짜리
    const out = seriesOccurrences('WEEKLY', { interval: 1, weekdays: [2, 4], end: { type: 'COUNT', count: 4 } },
      '2026-12-07', '2026-12-07', CAL)
    expect(out.map((o) => o.start)).toEqual(['2026-12-08', '2026-12-10', '2026-12-15', '2026-12-17'])
    expect(out[0].end).toBe('2026-12-08') // 기간 길이 보존 (1일)
  })

  it('DAILY는 영업일만 밟는다 (금 → 월 → 화)', () => {
    const out = seriesOccurrences('DAILY', { interval: 1, end: { type: 'COUNT', count: 3 } },
      '2026-12-11', '2026-12-11', CAL) // 금요일
    expect(out.map((o) => o.start)).toEqual(['2026-12-11', '2026-12-14', '2026-12-15'])
  })

  it('MONTHLY 종료 날짜(UNTIL)는 시작일 기준 포함', () => {
    const out = seriesOccurrences('MONTHLY', { interval: 1, end: { type: 'UNTIL', date: '2027-02-15' } },
      '2026-12-01', '2026-12-03', CAL)
    expect(out.map((o) => o.start)).toEqual(['2026-12-01', '2027-01-01', '2027-02-01'])
    expect(out[2].end).toBe('2027-02-03')
  })

  it('종료 없음(NONE)은 12개월치만 선생성', () => {
    const out = seriesOccurrences('WEEKLY', { interval: 1, end: { type: 'NONE' } },
      '2026-12-07', '2026-12-11', CAL)
    expect(out.length).toBe(53) // 2026-12-07 ~ 2027-12-07 사이 매주
    expect(out[out.length - 1].start).toBe('2027-12-06')
  })

  it('회차 수는 상한(MAX_OCCURRENCES)을 넘지 않는다', () => {
    const out = seriesOccurrences('DAILY', { interval: 1, end: { type: 'COUNT', count: 999 } },
      '2026-12-07', '2026-12-07', CAL)
    expect(out.length).toBe(MAX_OCCURRENCES)
  })

  it('QUARTERLY 매 1분기 = 3개월 간격', () => {
    const out = seriesOccurrences('QUARTERLY', { interval: 1, end: { type: 'COUNT', count: 3 } },
      '2026-12-01', '2026-12-05', CAL)
    expect(out.map((o) => o.start)).toEqual(['2026-12-01', '2027-03-01', '2027-06-01'])
  })
})

describe('isSeriesLast / seriesEndNote', () => {
  const mk = (id: string, startDate: string): Task => ({
    id, partId: 'p', cycleType: 'WEEKLY', title: 't',
    startDate, endDate: startDate, status: 'TODO',
    estimatedHours: 1, progress: 0, checklist: [],
    seriesId: 's1', createdAt: '', updatedAt: '',
  })
  it('시리즈에서 시작일이 가장 늦은 TASK만 마지막으로 판정', () => {
    const tasks = [mk('a', '2026-12-07'), mk('b', '2026-12-14'), mk('c', '2026-12-21')]
    expect(isSeriesLast(tasks[2], tasks)).toBe(true)
    expect(isSeriesLast(tasks[1], tasks)).toBe(false)
    // 이후 회차가 삭제되면 그 앞이 마지막이 된다
    expect(isSeriesLast(tasks[1], tasks.slice(0, 2))).toBe(true)
  })
  it('seriesId 없으면 마지막 아님, 종료 사유별 안내 문구', () => {
    const single = { ...mk('x', '2026-12-07'), seriesId: undefined }
    expect(isSeriesLast(single, [single])).toBe(false)
    expect(seriesEndNote({ interval: 1, end: { type: 'COUNT', count: 5 } })).toContain('5회')
    expect(seriesEndNote({ interval: 1, end: { type: 'UNTIL', date: '2027-03-04' } })).toContain('2027-03-04')
    expect(seriesEndNote({ interval: 1, end: { type: 'NONE' } })).toContain('개월치')
  })
})

describe('periodKeyLabel — 내부 주기 키를 사람이 읽는 표기로', () => {
  it('주/월/분기/반기/년 키를 각각 변환한다', () => {
    expect(periodKeyLabel('2026-W50')).toBe('12-07 ~ 12-11 주')
    expect(periodKeyLabel('2026-12')).toBe('2026년 12월')
    expect(periodKeyLabel('2026-Q4')).toBe('2026년 4분기')
    expect(periodKeyLabel('2026-H2')).toBe('2026년 하반기')
    expect(periodKeyLabel('2026')).toBe('2026년')
    expect(periodKeyLabel('ONGOING-2026-12-09')).toBe('2026-12-09')
  })
  it('알 수 없는 형식은 그대로 둔다', () => {
    expect(periodKeyLabel('뭔가-다른값')).toBe('뭔가-다른값')
  })
})
