import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'

export interface WorkCalendar {
  workingWeekdays: number[]
  holidays: string[]
}

export const toDate = (iso: string): Date => parseISO(iso)
export const toISO = (d: Date): string => format(d, 'yyyy-MM-dd')

export function isWorkingDay(iso: string, cal: WorkCalendar): boolean {
  return cal.workingWeekdays.includes(toDate(iso).getDay()) && !cal.holidays.includes(iso)
}

export function datesInRange(startISO: string, endISO: string): string[] {
  const days = differenceInCalendarDays(toDate(endISO), toDate(startISO))
  if (days < 0) return []
  return Array.from({ length: days + 1 }, (_, i) => toISO(addDays(toDate(startISO), i)))
}

export function workingDaysInRange(startISO: string, endISO: string, cal: WorkCalendar): string[] {
  return datesInRange(startISO, endISO).filter((d) => isWorkingDay(d, cal))
}

export function countWorkingDays(startISO: string, endISO: string, cal: WorkCalendar): number {
  return workingDaysInRange(startISO, endISO, cal).length
}

export const minISO = (a: string, b: string): string => (a <= b ? a : b)
export const maxISO = (a: string, b: string): string => (a >= b ? a : b)

export function weekDatesOf(iso: string): string[] {
  const d = toDate(iso)
  const monday = addDays(d, -((d.getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => toISO(addDays(monday, i)))
}

export function nextWorkingDayOnOrAfter(iso: string, cal: WorkCalendar): string {
  let d = toDate(iso)
  for (let i = 0; i < 366 && !isWorkingDay(toISO(d), cal); i++) d = addDays(d, 1)
  return toISO(d)
}

// 표시용 주간 그리드(월~금)가 기준: 토/일이면 다가오는 주 월요일을 앵커로
export function weekendAdjustedAnchor(iso: string): string {
  const day = toDate(iso).getDay()
  if (day === 6) return toISO(addDays(toDate(iso), 2))
  if (day === 0) return toISO(addDays(toDate(iso), 1))
  return iso
}
