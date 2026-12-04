import {
  addDays, addMonths, addQuarters, addYears, format, getQuarter,
  lastDayOfMonth, startOfMonth, startOfQuarter, startOfYear,
} from 'date-fns'
import type { CycleType, Task, TaskTemplate, TemplateChecklistItem } from '../types'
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
