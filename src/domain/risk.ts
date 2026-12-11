import { addDays, differenceInCalendarDays } from 'date-fns'
import type { TaskStatus } from '../types'
import { countWorkingDays, toDate, toISO, type WorkCalendar } from './dates'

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
  // 마감임박: 오늘 시작하는 짧은 TASK는 '임박'이 아니라 그냥 '오늘 할 일' —
  // 시작일이 이미 지난 TASK만 D-n 규칙을 적용한다 (마감 초과 포함)
  if (
    input.startDate < todayISO &&
    differenceInCalendarDays(toDate(input.endDate), toDate(todayISO)) <= settings.dueSoonDays
  ) {
    reasons.push('DUE_SOON')
  }
  if (settings.progressLagEnabled && todayISO >= input.startDate) {
    const total = countWorkingDays(input.startDate, input.endDate, settings)
    if (total > 0) {
      // 경과율은 '지난' 영업일 기준 — 진행 중인 오늘은 제외한다 (첫날부터 지연으로 뜨지 않게).
      // 마감을 넘겼으면 기간 전체가 지난 것으로 본다.
      const cutoff = todayISO > input.endDate ? input.endDate : toISO(addDays(toDate(todayISO), -1))
      const elapsed = cutoff < input.startDate ? 0 : countWorkingDays(input.startDate, cutoff, settings)
      if ((elapsed / total) * 100 > input.progress) reasons.push('PROGRESS_LAG')
    }
  }
  return reasons
}

export function isAtRisk(input: RiskInput, todayISO: string, settings: RiskSettings): boolean {
  return assessRisk(input, todayISO, settings).length > 0
}
