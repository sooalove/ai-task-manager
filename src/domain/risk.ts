import { differenceInCalendarDays } from 'date-fns'
import type { TaskStatus } from '../types'
import { countWorkingDays, minISO, toDate, type WorkCalendar } from './dates'

export type RiskReason = 'DUE_SOON' | 'PROGRESS_LAG'

export interface RiskInput {
  startDate: string
  endDate: string
  progress: number
  status: TaskStatus
}

export interface RiskSettings extends WorkCalendar {
  dueSoonDays: number
  progressLagEnabled: boolean
}

export function assessRisk(input: RiskInput, todayISO: string, settings: RiskSettings): RiskReason[] {
  if (input.status === 'DONE') return []
  const reasons: RiskReason[] = []
  if (differenceInCalendarDays(toDate(input.endDate), toDate(todayISO)) <= settings.dueSoonDays) {
    reasons.push('DUE_SOON')
  }
  if (settings.progressLagEnabled && todayISO >= input.startDate) {
    const total = countWorkingDays(input.startDate, input.endDate, settings)
    if (total > 0) {
      const elapsed = countWorkingDays(input.startDate, minISO(todayISO, input.endDate), settings)
      if ((elapsed / total) * 100 > input.progress) reasons.push('PROGRESS_LAG')
    }
  }
  return reasons
}

export function isAtRisk(input: RiskInput, todayISO: string, settings: RiskSettings): boolean {
  return assessRisk(input, todayISO, settings).length > 0
}
