import { format } from 'date-fns'
import type { CycleType, TaskStatus } from '../types'

export const fmtH = (h: number): string => `${(Math.round(h * 10) / 10).toFixed(1)}h`

export const CYCLE_LABEL: Record<CycleType, string> = {
  SINGLE: '📌단일', DAILY: '🔄일별', WEEKLY: '🔄주별', MONTHLY: '🔄월별',
  QUARTERLY: '🔄분기', SEMI_ANNUAL: '🔄반기', ANNUAL: '🔄년별', ONGOING: '🔁상시',
}

export const STATUS_LABEL: Record<TaskStatus, string> = {
  TODO: '예정', IN_PROGRESS: '진행 중', DONE: '완료',
}

export const todayISO = (): string => format(new Date(), 'yyyy-MM-dd')
