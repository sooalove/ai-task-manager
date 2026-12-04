import { describe, expect, it } from 'vitest'
import {
  countWorkingDays, datesInRange, isWorkingDay, maxISO, minISO,
  weekDatesOf, workingDaysInRange, type WorkCalendar,
} from './dates'

const CAL: WorkCalendar = { workingWeekdays: [1, 2, 3, 4, 5], holidays: [] }

describe('dates', () => {
  it('주말과 공휴일은 영업일이 아니다', () => {
    expect(isWorkingDay('2026-12-07', CAL)).toBe(true) // 월
    expect(isWorkingDay('2026-12-13', CAL)).toBe(false) // 일
    expect(isWorkingDay('2026-12-25', { ...CAL, holidays: ['2026-12-25'] })).toBe(false) // 금, 공휴일
  })

  it('datesInRange는 양끝 포함, 역순이면 빈 배열', () => {
    expect(datesInRange('2026-12-07', '2026-12-09')).toEqual(['2026-12-07', '2026-12-08', '2026-12-09'])
    expect(datesInRange('2026-12-09', '2026-12-07')).toEqual([])
  })

  it('workingDaysInRange / countWorkingDays는 주말을 제외한다', () => {
    // 12-07(월)~12-13(일): 영업일 5일
    expect(workingDaysInRange('2026-12-07', '2026-12-13', CAL)).toHaveLength(5)
    expect(countWorkingDays('2026-12-07', '2026-12-13', CAL)).toBe(5)
    // 공휴일 하루 제외
    expect(countWorkingDays('2026-12-07', '2026-12-13', { ...CAL, holidays: ['2026-12-09'] })).toBe(4)
  })

  it('minISO/maxISO는 문자열 비교', () => {
    expect(minISO('2026-12-07', '2026-12-09')).toBe('2026-12-07')
    expect(maxISO('2026-12-07', '2026-12-09')).toBe('2026-12-09')
  })

  it('weekDatesOf는 월요일 시작 7일을 돌려준다', () => {
    const week = weekDatesOf('2026-12-09') // 수요일
    expect(week[0]).toBe('2026-12-07') // 월
    expect(week[4]).toBe('2026-12-11') // 금
    expect(week).toHaveLength(7)
  })
})
