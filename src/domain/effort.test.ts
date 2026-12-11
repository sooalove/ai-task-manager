import { describe, expect, it } from 'vitest'
import { divideHours, effortOutlook, splitPeriod, workLogTotals } from './effort'

const S = {
  standardDailyHours: 8,
  workingWeekdays: [1, 2, 3, 4, 5],
  holidays: [] as string[],
}
const TODAY = '2026-12-09' // 수

describe('effortOutlook (공수 대비 지연 예측)', () => {
  const base = { startDate: '2026-12-07', status: 'IN_PROGRESS' as const }

  it('여유: 남은 공수가 적으면 OK', () => {
    const r = effortOutlook({ ...base, endDate: '2026-12-11', estimatedHours: 4, progress: 50 }, TODAY, S)
    // 남은 2h ÷ 남은 영업일 3일(수·목·금) ≈ 0.7h/일
    expect(r.remainingHours).toBe(2)
    expect(r.workdaysLeft).toBe(3)
    expect(r.severity).toBe('OK')
  })

  it('빠듯함: 필요 일평균이 표준의 절반을 넘으면 WARN', () => {
    const r = effortOutlook({ ...base, endDate: '2026-12-10', estimatedHours: 10, progress: 0 }, TODAY, S)
    // 남은 10h ÷ 2일 = 5h/일 > 4h
    expect(r.requiredPerDay).toBe(5)
    expect(r.severity).toBe('WARN')
  })

  it('기한 내 불가: 필요 일평균이 표준 근무시간을 초과', () => {
    const r = effortOutlook({ ...base, endDate: '2026-12-10', estimatedHours: 40, progress: 50 }, TODAY, S)
    // 남은 20h ÷ 2일 = 10h/일 > 8h
    expect(r.severity).toBe('IMPOSSIBLE')
  })

  it('마감이 지났는데 공수가 남으면 불가', () => {
    const r = effortOutlook({ ...base, endDate: '2026-12-08', estimatedHours: 4, progress: 50 }, TODAY, S)
    expect(r.workdaysLeft).toBe(0)
    expect(r.severity).toBe('IMPOSSIBLE')
  })

  it('DONE은 항상 OK, 남은 공수 0', () => {
    const r = effortOutlook({ ...base, status: 'DONE', endDate: '2026-12-08', estimatedHours: 4, progress: 100 }, TODAY, S)
    expect(r.remainingHours).toBe(0)
    expect(r.severity).toBe('OK')
  })
})

describe('divideHours (멀티 담당 공수 균등 분할)', () => {
  it('10h를 3명이 0.5 단위로: 합이 보존되고 최대 한 단위 차이', () => {
    expect(divideHours(10, 3, 0.5)).toEqual([3.5, 3.5, 3])
  })
  it('딱 나누어떨어지면 균등', () => {
    expect(divideHours(3, 2, 0.5)).toEqual([1.5, 1.5])
  })
  it('1h를 2명이: 각 0.5', () => {
    expect(divideHours(1, 2, 0.5)).toEqual([0.5, 0.5])
  })
})

describe('splitPeriod (기간을 영업일 기준 N개 구간으로)', () => {
  const CAL = { workingWeekdays: [1, 2, 3, 4, 5], holidays: [] as string[] }

  it('영업일 10일을 3구간으로: 4/3/3일, 경계가 영업일', () => {
    // 2026-12-07(월)~2026-12-18(금): 영업일 10일
    expect(splitPeriod('2026-12-07', '2026-12-18', 3, CAL)).toEqual([
      { start: '2026-12-07', end: '2026-12-10' },
      { start: '2026-12-11', end: '2026-12-15' },
      { start: '2026-12-16', end: '2026-12-18' },
    ])
  })

  it('영업일 수가 구간 수보다 적으면 null', () => {
    expect(splitPeriod('2026-12-07', '2026-12-08', 3, CAL)).toBeNull()
  })

  it('딱 맞으면 하루짜리 구간들', () => {
    expect(splitPeriod('2026-12-07', '2026-12-08', 2, CAL)).toEqual([
      { start: '2026-12-07', end: '2026-12-07' },
      { start: '2026-12-08', end: '2026-12-08' },
    ])
  })
})

describe('workLogTotals — 날짜별 수행시간 합계', () => {
  it('여러 TASK의 같은 날짜 기록을 합산하고, 기록 없는 날은 0으로 두지 않는다', () => {
    const tasks: Array<{ workLog?: Record<string, number> }> = [
      { workLog: { '2026-12-07': 2, '2026-12-08': 1.5 } },
      { workLog: { '2026-12-08': 3 } },
      {}, // workLog 없는 TASK
    ]
    expect(workLogTotals(tasks, ['2026-12-07', '2026-12-08', '2026-12-09'])).toEqual({
      '2026-12-07': 2,
      '2026-12-08': 4.5,
    })
  })

  it('보는 기간 밖의 기록은 무시한다', () => {
    const tasks = [{ workLog: { '2026-11-30': 8, '2026-12-07': 1 } }]
    expect(workLogTotals(tasks, ['2026-12-07'])).toEqual({ '2026-12-07': 1 })
  })

  it('부동소수 합산 오차를 0.01h 단위로 정리한다', () => {
    const tasks = [{ workLog: { '2026-12-07': 0.1 } }, { workLog: { '2026-12-07': 0.2 } }]
    expect(workLogTotals(tasks, ['2026-12-07'])).toEqual({ '2026-12-07': 0.3 })
  })
})
