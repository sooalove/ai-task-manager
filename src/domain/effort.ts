import type { TaskStatus } from '../types'
import { countWorkingDays, workingDaysInRange, type WorkCalendar } from './dates'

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

// 기간을 영업일 기준으로 n개의 연속 구간으로 분할 (앞 구간부터 하루씩 더 가져감).
// 영업일 수 < n 이면 null.
export function splitPeriod(
  startISO: string,
  endISO: string,
  n: number,
  cal: WorkCalendar,
): { start: string; end: string }[] | null {
  const days = workingDaysInRange(startISO, endISO, cal)
  if (days.length < n) return null
  const base = Math.floor(days.length / n)
  const extra = days.length - base * n
  const out: { start: string; end: string }[] = []
  let idx = 0
  for (let i = 0; i < n; i++) {
    const size = base + (i < extra ? 1 : 0)
    out.push({ start: days[idx], end: days[idx + size - 1] })
    idx += size
  }
  return out
}

/** 날짜별 수행시간 합계 — 보는 기간(days)에 있는 workLog 기록만 더한다 */
export function workLogTotals(
  tasks: Array<{ workLog?: Record<string, number> }>,
  days: string[],
): Record<string, number> {
  const inView = new Set(days)
  const totals: Record<string, number> = {}
  for (const t of tasks) {
    for (const [date, hours] of Object.entries(t.workLog ?? {})) {
      if (!inView.has(date)) continue
      totals[date] = Math.round(((totals[date] ?? 0) + hours) * 100) / 100
    }
  }
  return totals
}
