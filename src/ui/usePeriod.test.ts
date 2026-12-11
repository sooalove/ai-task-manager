import { describe, expect, it } from 'vitest'
import { containsToday, displayDays, movePrevNext, periodLabel } from './usePeriod'

describe('displayDays', () => {
  it('일 단위: 해당 날짜 하루 (주말이면 다음 평일)', () => {
    expect(displayDays('day', '2026-12-09')).toEqual(['2026-12-09'])
    expect(displayDays('day', '2026-12-05')).toEqual(['2026-12-07']) // 토 → 월
  })
  it('주 단위: 월~금 5일', () => {
    expect(displayDays('week', '2026-12-09')).toEqual([
      '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11',
    ])
  })
  it('월 단위: 그 달의 평일 전체 (2026-12 = 23일)', () => {
    const days = displayDays('month', '2026-12-09')
    expect(days).toHaveLength(23)
    expect(days[0]).toBe('2026-12-01')
    expect(days[days.length - 1]).toBe('2026-12-31')
    expect(days).not.toContain('2026-12-05') // 토 제외
  })
})

describe('periodLabel', () => {
  it('일/주/월 라벨', () => {
    expect(periodLabel('day', ['2026-12-09'], '2026-12-09')).toBe('2026-12-09 (수)')
    expect(periodLabel('week', displayDays('week', '2026-12-09'), '2026-12-09')).toBe('2026-12-07 ~ 2026-12-11')
    expect(periodLabel('month', displayDays('month', '2026-12-09'), '2026-12-09')).toBe('2026년 12월')
  })
})

describe('movePrevNext', () => {
  it('일: 평일 단위로 이동 (월요일 이전 = 금요일)', () => {
    expect(movePrevNext('day', '2026-12-07', -1)).toBe('2026-12-04')
    expect(movePrevNext('day', '2026-12-11', 1)).toBe('2026-12-14')
  })
  it('주: ±7일, 월: ±1개월', () => {
    expect(movePrevNext('week', '2026-12-09', 1)).toBe('2026-12-16')
    expect(movePrevNext('month', '2026-12-09', 1).slice(0, 7)).toBe('2027-01')
  })
})

describe('containsToday', () => {
  it('보는 기간이 오늘을 품는지 판정한다', () => {
    expect(containsToday('week', '2026-12-09', '2026-12-09')).toBe(true)
    expect(containsToday('week', '2026-12-02', '2026-12-09')).toBe(false)
    expect(containsToday('month', '2026-12-02', '2026-12-09')).toBe(true) // 같은 달
    expect(containsToday('month', '2026-11-30', '2026-12-09')).toBe(false) // 11월
  })
})

describe('일 뷰 앵커의 공휴일 처리 (2차 진단 M21)', () => {
  const CAL = { workingWeekdays: [1, 2, 3, 4, 5], holidays: ['2026-12-09'] }

  it('cal을 주면 일 뷰 앵커가 공휴일을 건너뛴다', () => {
    expect(displayDays('day', '2026-12-09', CAL)).toEqual(['2026-12-10'])
  })

  it('cal이 없으면 기존처럼 주말만 건너뛴다', () => {
    expect(displayDays('day', '2026-12-09')).toEqual(['2026-12-09'])
  })

  it('일 이동도 공휴일을 건너뛴다', () => {
    expect(movePrevNext('day', '2026-12-08', 1, CAL)).toBe('2026-12-10')
  })
})
