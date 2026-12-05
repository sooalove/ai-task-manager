import type { TaskStatus } from '../types'
import { countWorkingDays, type WorkCalendar } from './dates'

export interface EffortSettings extends WorkCalendar {
  standardDailyHours: number
}

export type EffortSeverity = 'OK' | 'WARN' | 'IMPOSSIBLE'

export interface EffortOutlook {
  remainingHours: number
  workdaysLeft: number
  requiredPerDay: number // workdaysLeft가 0이면 Infinity (남은 공수가 있을 때)
  severity: EffortSeverity
}

// 공수 대비 지연 예측: 남은 공수를 마감까지의 영업일로 나눈 '필요 일평균'으로 판단.
// 표준 근무시간 초과 → 기한 내 불가(IMPOSSIBLE), 절반 초과 → 빠듯함(WARN).
export function effortOutlook(
  task: { endDate: string; estimatedHours: number; progress: number; status: TaskStatus },
  todayISO: string,
  settings: EffortSettings,
): EffortOutlook {
  if (task.status === 'DONE') {
    return { remainingHours: 0, workdaysLeft: 0, requiredPerDay: 0, severity: 'OK' }
  }
  const remainingHours = Math.round((task.estimatedHours * (100 - task.progress)) / 10) / 10
  const workdaysLeft = todayISO > task.endDate ? 0 : countWorkingDays(todayISO, task.endDate, settings)
  if (workdaysLeft === 0) {
    return {
      remainingHours, workdaysLeft,
      requiredPerDay: remainingHours > 0 ? Infinity : 0,
      severity: remainingHours > 0 ? 'IMPOSSIBLE' : 'OK',
    }
  }
  const requiredPerDay = Math.round((remainingHours / workdaysLeft) * 10) / 10
  const severity: EffortSeverity =
    requiredPerDay > settings.standardDailyHours ? 'IMPOSSIBLE'
    : requiredPerDay > settings.standardDailyHours / 2 ? 'WARN'
    : 'OK'
  return { remainingHours, workdaysLeft, requiredPerDay, severity }
}

// 총 공수를 n명에게 unit 단위로 균등 분할 (합 보존, 앞사람부터 잔여 단위 배분)
export function divideHours(total: number, n: number, unit: number): number[] {
  const totalUnits = Math.round(total / unit)
  const baseUnits = Math.floor(totalUnits / n)
  const extra = totalUnits - baseUnits * n
  return Array.from({ length: n }, (_, i) =>
    Math.round((baseUnits + (i < extra ? 1 : 0)) * unit * 10) / 10)
}
