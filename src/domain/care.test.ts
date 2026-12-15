import { describe, expect, it } from 'vitest'
import { careLists, type CareSettings, type CareView } from './care'

// 오늘 = 2026-12-09 (수). 영업일 월~금, 공휴일 없음.
const TODAY = '2026-12-09'
const S: CareSettings = {
  workingWeekdays: [1, 2, 3, 4, 5], holidays: [],
  dueSoonDays: 1, progressLagEnabled: true, standardDailyHours: 8,
}

let seq = 0
const mk = (over: Partial<CareView> & Partial<CareView['task']>): CareView => {
  const { id, title, assigneeId, parentTaskId, ...rest } = over as Record<string, unknown>
  seq += 1
  return {
    task: {
      id: (id as string) ?? `t${seq}`,
      title: (title as string) ?? `TASK${seq}`,
      assigneeId: assigneeId as string | undefined,
      parentTaskId: parentTaskId as string | undefined,
    },
    startDate: '2026-12-07', endDate: '2026-12-11',
    status: 'IN_PROGRESS', estimatedHours: 2, progress: 50, isParent: false,
    ...(rest as Partial<CareView>),
  }
}

describe('careLists — 지연 위험', () => {
  it('마감을 넘긴 TASK는 기한 초과 D+n (최우선)', () => {
    const v = mk({ assigneeId: 'm1', endDate: '2026-12-08', progress: 10 })
    const { risky } = careLists([v], TODAY, S)
    expect(risky[0].badge).toMatchObject({ label: '기한 초과 D+1', tone: 'risk', solid: true })
  })

  it('남은 공수가 기한 내 불가면 기한 내 불가', () => {
    const v = mk({ assigneeId: 'm1', startDate: '2026-12-07', endDate: '2026-12-10', estimatedHours: 40, progress: 0 })
    const { risky } = careLists([v], TODAY, S)
    expect(risky[0].badge).toMatchObject({ label: '기한 내 불가', tone: 'risk', solid: true })
  })

  it('시작일이 지났는데 미착수(TODO)면 미착수 D+n', () => {
    const v = mk({ assigneeId: 'm1', status: 'TODO', startDate: '2026-12-08', endDate: '2026-12-20', estimatedHours: 4, progress: 0 })
    const { risky } = careLists([v], TODAY, S)
    expect(risky[0].badge).toMatchObject({ label: '미착수 D+1', tone: 'warn', solid: true })
  })

  it('빠듯하면(WARN) 일 Xh 필요', () => {
    const v = mk({ assigneeId: 'm1', startDate: '2026-12-07', endDate: '2026-12-10', estimatedHours: 10, progress: 0 })
    const { risky } = careLists([v], TODAY, S)
    expect(risky[0].badge).toMatchObject({ label: '일 5h 필요', tone: 'warn', solid: true })
  })

  it('마감 임박만이면 마감 D-n (outline)', () => {
    const v = mk({ assigneeId: 'm1', startDate: '2026-12-07', endDate: '2026-12-10', estimatedHours: 2, progress: 90 })
    const { risky } = careLists([v], TODAY, S)
    expect(risky[0].badge).toMatchObject({ label: '마감 D-1', tone: 'risk', solid: false })
  })

  it('진척 부진이면 진척 부진 n%', () => {
    const v = mk({ assigneeId: 'm1', startDate: '2026-12-07', endDate: '2026-12-15', estimatedHours: 2, progress: 10 })
    const { risky } = careLists([v], TODAY, S)
    expect(risky[0].badge).toMatchObject({ label: '진척 부진 10%', tone: 'warn', solid: false })
  })

  it('심각도 티어 순으로 정렬된다 (기한 초과 → 마감 임박)', () => {
    const soon = mk({ id: 'soon', assigneeId: 'm1', startDate: '2026-12-07', endDate: '2026-12-10', estimatedHours: 2, progress: 90 })
    const over = mk({ id: 'over', assigneeId: 'm1', endDate: '2026-12-08', progress: 10 })
    const { risky } = careLists([soon, over], TODAY, S)
    expect(risky.map((i) => i.view.task.id)).toEqual(['over', 'soon'])
  })
})

describe('careLists — 미리 준비', () => {
  it('5영업일 이내 시작하는 예정(TODO) TASK가 포함된다', () => {
    const v = mk({ assigneeId: 'm1', status: 'TODO', startDate: '2026-12-14', endDate: '2026-12-15', progress: 0 })
    const { prepare } = careLists([v], TODAY, S)
    expect(prepare).toHaveLength(1)
    expect(prepare[0].badge).toMatchObject({ label: '시작 D-5', tone: 'plan', solid: false })
  })

  it('5영업일보다 먼 시작은 빠지지만, 대형(16h 이상)은 10영업일까지 포함', () => {
    const small = mk({ id: 'small', assigneeId: 'm1', status: 'TODO', startDate: '2026-12-18', endDate: '2026-12-21', estimatedHours: 4, progress: 0 })
    const big = mk({ id: 'big', assigneeId: 'm1', status: 'TODO', startDate: '2026-12-18', endDate: '2026-12-24', estimatedHours: 16, progress: 0 })
    const { prepare } = careLists([small, big], TODAY, S)
    expect(prepare.map((i) => i.view.task.id)).toEqual(['big'])
  })

  it('미배정 TASK는 시작일이 멀어도 포함되고 unassigned 표시', () => {
    const v = mk({ status: 'TODO', startDate: '2027-01-20', endDate: '2027-01-22', progress: 0 })
    const { prepare } = careLists([v], TODAY, S)
    expect(prepare).toHaveLength(1)
    expect(prepare[0].unassigned).toBe(true)
  })

  it('시작일 오름차순으로 정렬된다', () => {
    const far = mk({ id: 'far', status: 'TODO', startDate: '2026-12-16', endDate: '2026-12-17', progress: 0 })
    const near = mk({ id: 'near', assigneeId: 'm1', status: 'TODO', startDate: '2026-12-10', endDate: '2026-12-11', progress: 0 })
    const { prepare } = careLists([far, near], TODAY, S)
    expect(prepare.map((i) => i.view.task.id)).toEqual(['near', 'far'])
  })
})

describe('careLists — 공통 규칙', () => {
  it('양쪽 조건에 걸리면 지연 위험에만 한 번 나온다', () => {
    const v = mk({ status: 'TODO', startDate: '2026-12-08', endDate: '2026-12-20', estimatedHours: 4, progress: 0 }) // 미착수 + 미배정
    const { risky, prepare } = careLists([v], TODAY, S)
    expect(risky).toHaveLength(1)
    expect(risky[0].unassigned).toBe(true)
    expect(prepare).toHaveLength(0)
  })

  it('완료와 상위 TASK는 제외된다', () => {
    const done = mk({ assigneeId: 'm1', status: 'DONE', endDate: '2026-12-08' })
    const parent = mk({ assigneeId: 'm1', endDate: '2026-12-08', isParent: true })
    const { risky, prepare } = careLists([done, parent], TODAY, S)
    expect(risky).toHaveLength(0)
    expect(prepare).toHaveLength(0)
  })
})
