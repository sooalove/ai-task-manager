import {
  addDays, addMonths, addQuarters, addYears, differenceInCalendarDays, format, getQuarter,
  lastDayOfMonth, startOfMonth, startOfQuarter, startOfWeek, startOfYear,
} from 'date-fns'
import type { CycleType, RecurrenceRule, Task, TaskTemplate, TemplateChecklistItem } from '../types'
import { isWorkingDay, toDate, toISO, workingDaysInRange, type WorkCalendar } from './dates'

export interface Period {
  start: string
  end: string
  periodKey: string
}

function spanToPeriod(startISO: string, endISO: string, periodKey: string, cal: WorkCalendar): Period {
  const wd = workingDaysInRange(startISO, endISO, cal)
  return { start: wd[0] ?? startISO, end: wd[wd.length - 1] ?? endISO, periodKey }
}

export function nextPeriod(cycle: CycleType, fromISO: string, cal: WorkCalendar): Period | null {
  const from = toDate(fromISO)
  switch (cycle) {
    case 'SINGLE':
    case 'ONGOING':
      return null
    case 'DAILY': {
      let d = addDays(from, 1)
      while (!isWorkingDay(toISO(d), cal)) d = addDays(d, 1)
      const iso = toISO(d)
      return { start: iso, end: iso, periodKey: iso }
    }
    case 'WEEKLY': {
      const nextMonday = addDays(from, 7 - ((from.getDay() + 6) % 7))
      const nextSunday = addDays(nextMonday, 6)
      return spanToPeriod(toISO(nextMonday), toISO(nextSunday), format(nextMonday, "RRRR-'W'II"), cal)
    }
    case 'MONTHLY': {
      const start = startOfMonth(addMonths(from, 1))
      return spanToPeriod(toISO(start), toISO(lastDayOfMonth(start)), format(start, 'yyyy-MM'), cal)
    }
    case 'QUARTERLY': {
      const start = startOfQuarter(addQuarters(from, 1))
      const end = addDays(startOfQuarter(addQuarters(start, 1)), -1)
      return spanToPeriod(toISO(start), toISO(end), `${format(start, 'yyyy')}-Q${getQuarter(start)}`, cal)
    }
    case 'SEMI_ANNUAL': {
      const y = from.getFullYear()
      const firstHalf = from.getMonth() < 6
      const start = firstHalf ? new Date(y, 6, 1) : new Date(y + 1, 0, 1)
      const end = firstHalf ? new Date(y, 11, 31) : new Date(y + 1, 5, 30)
      const half = start.getMonth() === 6 ? 'H2' : 'H1'
      return spanToPeriod(toISO(start), toISO(end), `${start.getFullYear()}-${half}`, cal)
    }
    case 'ANNUAL': {
      const start = startOfYear(addYears(from, 1))
      return spanToPeriod(toISO(start), toISO(new Date(start.getFullYear(), 11, 31)), format(start, 'yyyy'), cal)
    }
  }
}

export interface GeneratedTasks {
  parent: Task
  children: Task[]
}

export function instantiateTemplate(
  tpl: TaskTemplate,
  period: Period,
  idGen: () => string,
  nowISO: string,
): GeneratedTasks {
  const mkChecklist = (items: TemplateChecklistItem[]) =>
    items.map((c) => ({ id: idGen(), text: c.text, done: false }))
  const hasKids = tpl.children.length > 0
  const parent: Task = {
    id: idGen(), partId: tpl.partId, templateId: tpl.id,
    cycleType: tpl.cycleType, title: tpl.title,
    description: tpl.description, prerequisites: tpl.prerequisites,
    assigneeId: tpl.defaultAssigneeId,
    startDate: period.start, endDate: period.end,
    status: 'TODO',
    estimatedHours: hasKids
      ? tpl.children.reduce((s, c) => s + c.estimatedHours, 0)
      : tpl.estimatedHours,
    progress: 0,
    checklist: hasKids ? [] : mkChecklist(tpl.checklist),
    createdAt: nowISO, updatedAt: nowISO,
  }
  const children: Task[] = tpl.children.map((c) => ({
    id: idGen(), partId: tpl.partId, parentTaskId: parent.id, templateId: tpl.id,
    cycleType: tpl.cycleType, title: c.title,
    description: c.description, prerequisites: c.prerequisites,
    assigneeId: c.defaultAssigneeId ?? tpl.defaultAssigneeId,
    startDate: period.start, endDate: period.end,
    status: 'TODO', estimatedHours: c.estimatedHours, progress: 0,
    checklist: mkChecklist(c.checklist),
    createdAt: nowISO, updatedAt: nowISO,
  }))
  return { parent, children }
}

export function refineTemplate(
  tpl: TaskTemplate,
  parent: Task,
  children: Task[],
  nowISO: string,
): TaskTemplate {
  const refinedChildren = tpl.children.map((c) => {
    const match = children.find((t) => t.title === c.title)
    if (!match) return c
    return {
      ...c,
      estimatedHours: match.actualHours ?? c.estimatedHours,
      prerequisites: match.prerequisites ?? c.prerequisites,
      checklist: match.checklist.map((i) => ({ text: i.text })),
    }
  })
  const hasKids = refinedChildren.length > 0
  return {
    ...tpl,
    children: refinedChildren,
    estimatedHours: hasKids
      ? refinedChildren.reduce((s, c) => s + c.estimatedHours, 0)
      : (parent.actualHours ?? tpl.estimatedHours),
    prerequisites: parent.prerequisites ?? tpl.prerequisites,
    checklist: hasKids ? tpl.checklist : parent.checklist.map((i) => ({ text: i.text })),
    updatedAt: nowISO,
  }
}

// ─── 구글 캘린더식 반복 시리즈 ────────────────────────────────

export interface Occurrence {
  start: string
  end: string
}

export const MAX_OCCURRENCES = 120 // 한 번에 생성하는 회차 상한
export const NO_END_HORIZON_MONTHS = 12 // 종료 '없음'일 때 선생성 범위

// 반복 간격의 단위 표기 (업무 주기에서 파생)
export const RECUR_UNIT_LABEL: Record<CycleType, string> = {
  SINGLE: '', ONGOING: '',
  DAILY: '일(영업일)', WEEKLY: '주', MONTHLY: '개월',
  QUARTERLY: '분기', SEMI_ANNUAL: '반기', ANNUAL: '년',
}

// 회차 시작일 후보를 오름차순으로 무한 생성 — 소비 측에서 종료 조건으로 끊는다
function* candidateStarts(
  cycle: CycleType, rule: RecurrenceRule, firstStart: string, cal: WorkCalendar,
): Generator<string> {
  const interval = Math.max(1, Math.floor(rule.interval || 1))
  const first = toDate(firstStart)
  switch (cycle) {
    case 'DAILY': {
      // 영업일 기준 N일 간격
      let d = first
      yield toISO(d)
      for (;;) {
        let steps = interval
        while (steps > 0) {
          d = addDays(d, 1)
          if (isWorkingDay(toISO(d), cal)) steps--
        }
        yield toISO(d)
      }
    }
    case 'WEEKLY': {
      const days = [...new Set(rule.weekdays ?? [])].sort()
      if (days.length === 0) {
        // 요일 미선택: 같은 구간을 N주 간격으로 이동
        for (let w = 0; ; w++) yield toISO(addDays(first, w * interval * 7))
      }
      // 요일 선택: 시작일이 속한 주(월요일 기준)부터 N주 간격, 선택 요일마다 1회
      const monday = addDays(first, -((first.getDay() + 6) % 7))
      for (let w = 0; ; w++) {
        const base = addDays(monday, w * interval * 7)
        for (const wd of days) {
          const d = addDays(base, (wd + 6) % 7) // 월=0 … 일=6 오프셋
          const iso = toISO(d)
          if (iso >= firstStart) yield iso
        }
      }
    }
    case 'MONTHLY':
      for (let k = 0; ; k++) yield toISO(addMonths(first, k * interval))
    case 'QUARTERLY':
      for (let k = 0; ; k++) yield toISO(addMonths(first, k * 3 * interval))
    case 'SEMI_ANNUAL':
      for (let k = 0; ; k++) yield toISO(addMonths(first, k * 6 * interval))
    case 'ANNUAL':
      for (let k = 0; ; k++) yield toISO(addYears(first, k * interval))
    default:
      yield firstStart
      return
  }
}

// 반복 규칙으로 생성할 회차 목록. 기간 길이(firstStart~firstEnd)는 회차마다 보존된다.
export function seriesOccurrences(
  cycle: CycleType,
  rule: RecurrenceRule,
  firstStart: string,
  firstEnd: string,
  cal: WorkCalendar,
): Occurrence[] {
  if (cycle === 'SINGLE' || cycle === 'ONGOING') {
    return [{ start: firstStart, end: firstEnd }]
  }
  const durationDays = Math.max(0, differenceInCalendarDays(toDate(firstEnd), toDate(firstStart)))
  const horizon =
    rule.end.type === 'UNTIL' ? rule.end.date
      : rule.end.type === 'NONE' ? toISO(addMonths(toDate(firstStart), NO_END_HORIZON_MONTHS))
        : null
  const maxCount = rule.end.type === 'COUNT'
    ? Math.min(Math.max(1, Math.floor(rule.end.count)), MAX_OCCURRENCES)
    : MAX_OCCURRENCES

  const out: Occurrence[] = []
  for (const start of candidateStarts(cycle, rule, firstStart, cal)) {
    if (horizon && start > horizon) break
    out.push({ start, end: toISO(addDays(toDate(start), durationDays)) })
    if (out.length >= maxCount) break
  }
  return out
}

// 시리즈에서 '마지막 회차'인가 — 이후 회차가 삭제되면 그 앞 회차가 마지막이 된다
export function isSeriesLast(task: Task, tasks: Task[]): boolean {
  if (!task.seriesId) return false
  return !tasks.some((t) =>
    t.seriesId === task.seriesId && t.id !== task.id &&
    (t.startDate > task.startDate || (t.startDate === task.startDate && t.id > task.id)))
}

// 반복 종료 사유 설명 (마지막 회차 안내용)
export function seriesEndNote(rule?: RecurrenceRule): string {
  if (!rule) return '반복의 마지막 회차입니다.'
  switch (rule.end.type) {
    case 'COUNT': return `설정한 ${rule.end.count}회 반복의 마지막 회차입니다.`
    case 'UNTIL': return `${rule.end.date}까지 반복의 마지막 회차입니다.`
    case 'NONE': return `선생성된 ${NO_END_HORIZON_MONTHS}개월치의 마지막 회차입니다.`
  }
}

// 주기 키(2026-W50, 2026-12, 2026-Q4 …)를 사람이 읽는 기간 표기로
export function periodKeyLabel(key: string): string {
  const week = key.match(/^(\d{4})-W(\d{2})$/)
  if (week) {
    const monday = addDays(startOfWeek(new Date(Number(week[1]), 0, 4), { weekStartsOn: 1 }), (Number(week[2]) - 1) * 7)
    return `${format(monday, 'MM-dd')} ~ ${format(addDays(monday, 4), 'MM-dd')} 주`
  }
  const month = key.match(/^(\d{4})-(\d{2})$/)
  if (month) return `${month[1]}년 ${Number(month[2])}월`
  const quarter = key.match(/^(\d{4})-Q(\d)$/)
  if (quarter) return `${quarter[1]}년 ${quarter[2]}분기`
  const half = key.match(/^(\d{4})-H(\d)$/)
  if (half) return `${half[1]}년 ${half[2] === '1' ? '상' : '하'}반기`
  if (/^\d{4}$/.test(key)) return `${key}년`
  if (/^\d{4}-\d{2}-\d{2}$/.test(key)) return key
  const ongoing = key.match(/^ONGOING-(\d{4}-\d{2}-\d{2})$/)
  if (ongoing) return ongoing[1]
  return key
}
