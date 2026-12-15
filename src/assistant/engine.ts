import { addDays } from 'date-fns'
import { careLists } from '../domain/care'
import { nextWorkingDayOnOrAfter, toDate, toISO } from '../domain/dates'
import { dailyHoursForTask } from '../domain/workload'
import type {
  AssistantAdvice, AssistantEngine, AssistantInput, AssistantTaskView,
} from './types'

/**
 * 룰 기반 비서 엔진 — 각 룰은 (입력) → 조언[] 순수 함수.
 * 룰은 서로를 모르고(RULES 배열로만 묶인다), 엔진은 UI·스토어를 모른다.
 * AI로 고도화할 때는 이 파일 대신 같은 AssistantEngine 계약의 구현을 끼운다.
 */

const DEFAULT_END_HOUR = 18
const fmtH = (h: number) => `${h.toFixed(1)}h`
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`

type Rule = (ctx: Ctx) => AssistantAdvice[]

interface Ctx extends AssistantInput {
  /** 내 미완료 TASK */
  mine: AssistantTaskView[]
  /** 오늘과 겹치는 내 미완료 TASK */
  todays: AssistantTaskView[]
}

const overlaps = (v: AssistantTaskView, iso: string) => v.startDate <= iso && v.endDate >= iso

/** 특정 날짜에 계획된 분량 합계 — 가동률과 같은 균등 분배 기준 */
function hoursOn(views: AssistantTaskView[], iso: string, settings: AssistantInput['settings']) {
  let sum = 0
  for (const v of views) {
    const d = dailyHoursForTask(v, settings)
    if (d.dates.includes(iso)) sum += d.hoursPerDay
  }
  return Math.round(sum * 10) / 10
}

// ── 룰 1: 새 배정 알림 — 모르는 사이 내 앞으로 온 일을 가장 먼저 알린다
const newAssignments: Rule = (ctx) => {
  const known = new Set(ctx.memory.knownTaskIds)
  return ctx.mine
    .filter((v) => !known.has(v.task.id))
    .slice(0, 5)
    .map((v) => ({
      key: `assigned-${v.task.id}`,
      kind: 'alert' as const,
      icon: '📥',
      title: '새로 배정된 TASK가 있습니다',
      lines: [`${v.task.title} — ${md(v.startDate)}~${md(v.endDate)} · ${fmtH(v.estimatedHours)}`],
      taskIds: [v.task.id],
      priority: 5,
    }))
}

// ── 룰 2: 퇴근 전 브리핑 — 업무 종료 1시간 전부터 오늘 요약·내일 예정
const eveningBriefing: Rule = (ctx) => {
  const endHour = ctx.settings.workdayEndHour ?? DEFAULT_END_HOUR
  if (ctx.minutesOfDay < (endHour - 1) * 60) return []
  const doneToday = ctx.leaves.filter((v) =>
    v.task.assigneeId === ctx.memberId && v.status === 'DONE' &&
    (v.task.updatedAt ?? '').startsWith(ctx.todayISO))
  const unfinishedDueToday = ctx.todays.filter((v) => v.endDate === ctx.todayISO)
  const tomorrow = nextWorkingDayOnOrAfter(toISO(addDays(toDate(ctx.todayISO), 1)), ctx.settings)
  const tomorrows = ctx.mine.filter((v) => overlaps(v, tomorrow))
  const lines = [
    `오늘 완료 ${doneToday.length}건${doneToday.length > 0 ? ` — ${doneToday.map((v) => v.task.title).join(', ')}` : ''}`,
  ]
  if (unfinishedDueToday.length > 0) {
    lines.push(`⚠ 오늘 마감인데 미완료 ${unfinishedDueToday.length}건 — ${unfinishedDueToday.map((v) => `${v.task.title}(${v.progress}%)`).join(', ')}`)
  }
  lines.push(tomorrows.length > 0
    ? `내일(${md(tomorrow)}) 예정 ${tomorrows.length}건 · ${fmtH(hoursOn(tomorrows, tomorrow, ctx.settings))} — ${tomorrows.slice(0, 3).map((v) => v.task.title).join(', ')}${tomorrows.length > 3 ? ' 외' : ''}`
    : `내일(${md(tomorrow)}) 예정된 TASK가 없습니다.`)
  return [{
    key: `evening-${ctx.todayISO}`, kind: 'briefing', icon: '🌆',
    title: '퇴근 전 브리핑', lines,
    taskIds: [...unfinishedDueToday, ...tomorrows].map((v) => v.task.id),
    priority: 8,
  }]
}

// ── 룰 3: 오늘 브리핑 — 하루의 출발점
const morningBriefing: Rule = (ctx) => {
  const risky = careLists(ctx.mine, ctx.todayISO, ctx.settings).risky
  const lines = [
    ctx.todays.length > 0
      ? `오늘 할 일 ${ctx.todays.length}건 · 분량 ${fmtH(hoursOn(ctx.todays, ctx.todayISO, ctx.settings))}`
      : '오늘 예정된 TASK가 없습니다.',
  ]
  const dueToday = ctx.todays.filter((v) => v.endDate === ctx.todayISO)
  if (dueToday.length > 0) lines.push(`오늘 마감 ${dueToday.length}건 — ${dueToday.map((v) => v.task.title).join(', ')}`)
  if (risky.length > 0) {
    lines.push(`챙길 것 ${risky.length}건 — ${risky.slice(0, 3).map((i) => `${i.view.task.title}(${i.badge.label})`).join(', ')}${risky.length > 3 ? ' 외' : ''}`)
  }
  return [{
    key: `brief-${ctx.todayISO}`, kind: 'briefing', icon: '☀️',
    title: '오늘 브리핑', lines,
    taskIds: ctx.todays.map((v) => v.task.id),
    priority: 10,
  }]
}

// ── 룰 4: 지연 방지 넛지 — 마감을 지키도록 TASK별로 콕 집어 안내
const NUDGE_TIP: Record<string, string> = {
  risk: '오늘 이 TASK부터 처리하는 것이 좋겠습니다.',
  warn: '분량을 나누거나 기간·담당 조정을 검토해 보세요.',
}
const delayNudges: Rule = (ctx) => {
  const risky = careLists(ctx.mine, ctx.todayISO, ctx.settings).risky
  return risky.slice(0, 5).map((i) => ({
    key: `risk-${i.view.task.id}-${ctx.todayISO}`,
    kind: 'nudge' as const,
    icon: '⏰',
    title: `${i.badge.label} — ${i.view.task.title}`,
    lines: [
      `마감 ${md(i.view.endDate)} · 진행 ${i.view.progress}% · 예상 ${fmtH(i.view.estimatedHours)}`,
      NUDGE_TIP[i.badge.tone] ?? NUDGE_TIP.warn,
    ],
    taskIds: [i.view.task.id],
    priority: 20,
  }))
}

const RULES: Rule[] = [newAssignments, eveningBriefing, morningBriefing, delayNudges]

export const ruleEngine: AssistantEngine = {
  evaluate(input) {
    const mine = input.leaves.filter((v) =>
      !v.isParent && v.task.assigneeId === input.memberId && v.status !== 'DONE')
    const ctx: Ctx = { ...input, mine, todays: mine.filter((v) => overlaps(v, input.todayISO)) }
    return RULES
      .flatMap((rule) => rule(ctx))
      .filter((a) => !(a.key in input.memory.dismissed))
      .sort((a, b) => a.priority - b.priority)
  },
}
