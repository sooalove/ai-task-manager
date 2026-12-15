import { addDays, differenceInCalendarDays } from 'date-fns'
import type { TaskStatus } from '../types'
import { toDate, toISO, workingDaysInRange } from './dates'
import { assessRisk, type RiskSettings } from './risk'
import { effortOutlook, type EffortSettings } from './effort'

/**
 * '챙겨야 할 TASK' 판정 — 파트 전체에서
 * ① 지연 위험(이미 문제이거나 조치가 필요한 것)과
 * ② 미리 준비(곧 시작하거나 배정이 필요한 것)를 추려 낸다.
 */

export type CareSettings = RiskSettings & EffortSettings

/** TaskView와 구조 호환되는 최소 입력 */
export interface CareView {
  task: { id: string; title: string; assigneeId?: string; parentTaskId?: string }
  startDate: string
  endDate: string
  status: TaskStatus
  estimatedHours: number
  progress: number
  isParent: boolean
}

export interface CareBadge {
  label: string
  /** risk = 이미 문제(빨강) · warn = 조치 필요(주황) · plan = 다가오는 일(파랑) */
  tone: 'risk' | 'warn' | 'plan'
  solid: boolean
}

export interface CareItem {
  view: CareView
  badge: CareBadge
  unassigned: boolean
  /** 행에 보여 줄 기준 날짜 — 지연 위험은 마감일, 미리 준비는 시작일 */
  date: string
}

/** 준비 알림 창: 기본 5영업일, 대형(16h 이상)·미배정은 10영업일 */
const PREPARE_WINDOW = 5
const PREPARE_WINDOW_WIDE = 10
const BIG_TASK_HOURS = 16

const daysFrom = (fromISO: string, to: string) =>
  differenceInCalendarDays(toDate(to), toDate(fromISO))

function riskyBadge(v: CareView, todayISO: string, s: CareSettings): { badge: CareBadge; tier: number } | null {
  const outlook = effortOutlook(v, todayISO, s)
  // 티어 0: 이미 선을 넘었다
  if (v.endDate < todayISO) {
    return { tier: 0, badge: { label: `기한 초과 D+${daysFrom(v.endDate, todayISO)}`, tone: 'risk', solid: true } }
  }
  if (outlook.severity === 'IMPOSSIBLE') {
    return { tier: 0, badge: { label: '기한 내 불가', tone: 'risk', solid: true } }
  }
  // 티어 1: 지금 손쓰면 막을 수 있다
  if (v.status === 'TODO' && v.startDate < todayISO) {
    return { tier: 1, badge: { label: `미착수 D+${daysFrom(v.startDate, todayISO)}`, tone: 'warn', solid: true } }
  }
  if (outlook.severity === 'WARN') {
    return { tier: 1, badge: { label: `일 ${outlook.requiredPerDay}h 필요`, tone: 'warn', solid: true } }
  }
  // 티어 2: 주시 대상
  const reasons = assessRisk(v, todayISO, s)
  if (reasons.includes('DUE_SOON')) {
    return { tier: 2, badge: { label: `마감 D-${Math.max(0, daysFrom(todayISO, v.endDate))}`, tone: 'risk', solid: false } }
  }
  if (reasons.includes('PROGRESS_LAG')) {
    return { tier: 2, badge: { label: `진척 부진 ${v.progress}%`, tone: 'warn', solid: false } }
  }
  return null
}

export function careLists(leaves: CareView[], todayISO: string, settings: CareSettings) {
  const active = leaves.filter((v) => !v.isParent && v.status !== 'DONE')

  const risky: Array<CareItem & { tier: number }> = []
  for (const view of active) {
    const r = riskyBadge(view, todayISO, settings)
    if (r) risky.push({ view, badge: r.badge, tier: r.tier, unassigned: !view.task.assigneeId, date: view.endDate })
  }
  risky.sort((a, b) =>
    a.tier - b.tier || a.view.endDate.localeCompare(b.view.endDate) ||
    b.view.estimatedHours - a.view.estimatedHours)

  const riskyIds = new Set(risky.map((i) => i.view.task.id))
  const tomorrow = toISO(addDays(toDate(todayISO), 1))
  const prepare: CareItem[] = []
  for (const view of active) {
    if (riskyIds.has(view.task.id)) continue // 지연 위험이 우선 — 한 TASK는 한 번만
    const unassigned = !view.task.assigneeId
    const upcoming = view.status === 'TODO' && view.startDate > todayISO
    const window = unassigned || view.estimatedHours >= BIG_TASK_HOURS ? PREPARE_WINDOW_WIDE : PREPARE_WINDOW
    const inWindow = upcoming && workingDaysInRange(tomorrow, view.startDate, settings).length <= window
    if (!inWindow && !unassigned) continue
    const dday = daysFrom(todayISO, view.startDate)
    prepare.push({
      view,
      badge: { label: dday <= 0 ? '오늘 시작' : `시작 D-${dday}`, tone: 'plan', solid: false },
      unassigned,
      date: view.startDate,
    })
  }
  prepare.sort((a, b) =>
    a.view.startDate.localeCompare(b.view.startDate) ||
    b.view.estimatedHours - a.view.estimatedHours)

  return { risky: risky.map(({ tier: _t, ...i }) => i), prepare }
}
