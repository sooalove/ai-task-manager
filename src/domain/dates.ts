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
