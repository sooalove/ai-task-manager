import { useState } from 'react'
import { addDays, addMonths, format, lastDayOfMonth, startOfMonth } from 'date-fns'
import { datesInRange, toDate, toISO, weekDatesOf, weekendAdjustedAnchor } from '../domain/dates'

export type PeriodScale = 'day' | 'week' | 'month'

export const WEEKDAY_SHORT = ['일', '월', '화', '수', '목', '금', '토']

const isWeekend = (iso: string) => {
  const dow = toDate(iso).getDay()
  return dow === 0 || dow === 6
}
const toWeekday = (iso: string, dir: 1 | -1): string => {
  let d = iso
  while (isWeekend(d)) d = toISO(addDays(toDate(d), dir))
  return d
}

// 표시용 날짜 배열: 일=하루, 주=월~금, 월=그 달의 평일 전체
export function displayDays(scale: PeriodScale, anchorISO: string): string[] {
  if (scale === 'day') return [toWeekday(anchorISO, 1)]
  if (scale === 'week') return weekDatesOf(anchorISO).slice(0, 5)
  const start = startOfMonth(toDate(anchorISO))
  return datesInRange(toISO(start), toISO(lastDayOfMonth(start))).filter((d) => !isWeekend(d))
}

export function periodLabel(scale: PeriodScale, days: string[], anchorISO: string): string {
  if (scale === 'day') return `${days[0]} (${WEEKDAY_SHORT[toDate(days[0]).getDay()]})`
  if (scale === 'week') return `${days[0]} ~ ${days[days.length - 1]}`
  return format(toDate(anchorISO), 'yyyy년 M월')
}

export function movePrevNext(scale: PeriodScale, anchorISO: string, dir: 1 | -1): string {
  if (scale === 'day') return toWeekday(toISO(addDays(toDate(toWeekday(anchorISO, 1)), dir)), dir)
  if (scale === 'week') return toISO(addDays(toDate(anchorISO), 7 * dir))
  return toISO(addMonths(toDate(anchorISO), dir))
}

export function usePeriod() {
  const [scale, setScale] = useState<PeriodScale>('week')
  const [anchor, setAnchor] = useState(() => weekendAdjustedAnchor(format(new Date(), 'yyyy-MM-dd')))
  const days = displayDays(scale, anchor)
  return {
    scale,
    setScale,
    anchor,
    days,
    label: periodLabel(scale, days, anchor),
    prev: () => setAnchor((a) => movePrevNext(scale, a, -1)),
    next: () => setAnchor((a) => movePrevNext(scale, a, 1)),
    today: () => setAnchor(weekendAdjustedAnchor(format(new Date(), 'yyyy-MM-dd'))),
    goTo: (iso: string) => setAnchor(iso),
  }
}
