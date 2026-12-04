import { describe, expect, it } from 'vitest'
import type { Task, TaskTemplate } from '../types'
import type { WorkCalendar } from './dates'
import { instantiateTemplate, nextPeriod, refineTemplate } from './recurrence'

const CAL: WorkCalendar = { workingWeekdays: [1, 2, 3, 4, 5], holidays: [] }

const TPL: TaskTemplate = {
  id: 'tpl1', partId: 'p', cycleType: 'WEEKLY', title: 'BI/DW 데이터 추출',
  prerequisites: 'DW 접근 권한', estimatedHours: 4,
  checklist: [{ text: '추출 쿼리 실행' }, { text: '결과 검증' }],
  children: [], defaultAssigneeId: 'm1', updatedAt: '',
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
