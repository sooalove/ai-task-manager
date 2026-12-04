import type { CapacityOverride, PartSettings } from '../types'
import { isWorkingDay, workingDaysInRange, type WorkCalendar } from './dates'
import { flattenViews, type TaskView } from './progress'

export type LoadStatus = 'OVERLOAD' | 'OK' | 'IDLE'

export interface DayLoad {
  date: string
  hours: number
  availableHours: number
  status: LoadStatus
  capacityLabel?: string
}

export function dailyHoursForTask(
  view: Pick<TaskView, 'startDate' | 'endDate' | 'estimatedHours'>,
  cal: WorkCalendar,
): { dates: string[]; hoursPerDay: number } {
  const dates = workingDaysInRange(view.startDate, view.endDate, cal)
  if (dates.length === 0) return { dates: [view.startDate], hoursPerDay: view.estimatedHours }
  return { dates, hoursPerDay: view.estimatedHours / dates.length }
}

export function judgeLoad(
  hours: number,
  availableHours: number,
  s: Pick<PartSettings, 'standardDailyHours' | 'overloadThresholdHours' | 'idleThresholdHours'>,
): LoadStatus {
  const overload = availableHours * (s.overloadThresholdHours / s.standardDailyHours)
  const idle = availableHours * (s.idleThresholdHours / s.standardDailyHours)
  if (hours > overload) return 'OVERLOAD'
  if (hours < idle) return 'IDLE'
  return 'OK'
}

export interface AssignedLoadInput {
  memberId: string
  views: TaskView[]
  dates: string[]
  overrides: CapacityOverride[]
  settings: PartSettings
  todayISO: string
}

export function memberDayLoads(input: AssignedLoadInput): DayLoad[] {
  const perDate = new Map<string, number>()
  const leaves = flattenViews(input.views).filter(
    (v) => !v.isParent && v.task.assigneeId === input.memberId,
  )
  for (const v of leaves) {
    const { dates, hoursPerDay } = dailyHoursForTask(v, input.settings)
    for (const d of dates) {
      if (v.status === 'DONE' && d > input.todayISO) continue
      perDate.set(d, (perDate.get(d) ?? 0) + hoursPerDay)
    }
  }
  return input.dates.map((date) => {
    const ov = input.overrides.find((o) => o.memberId === input.memberId && o.date === date)
    const availableHours = ov ? ov.availableHours : input.settings.standardDailyHours
    const hours = Math.round((perDate.get(date) ?? 0) * 10) / 10
    return {
      date, hours, availableHours,
      status: judgeLoad(hours, availableHours, input.settings),
      capacityLabel: ov?.label,
    }
  })
}

export function weeklySummary(
  loads: DayLoad[],
  cal: WorkCalendar,
): { totalHours: number; status: LoadStatus } {
  const workdays = loads.filter((l) => isWorkingDay(l.date, cal))
  const totalHours = Math.round(workdays.reduce((s, l) => s + l.hours, 0) * 10) / 10
  const status: LoadStatus = workdays.some((l) => l.status === 'OVERLOAD')
    ? 'OVERLOAD'
    : workdays.length > 0 && workdays.every((l) => l.status === 'IDLE')
      ? 'IDLE'
      : 'OK'
  return { totalHours, status }
}
