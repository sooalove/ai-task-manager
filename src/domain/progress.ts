import type { ChecklistItem, Task, TaskStatus } from '../types'
import { maxISO, minISO } from './dates'

export interface TaskView {
  task: Task
  isParent: boolean
  startDate: string
  endDate: string
  estimatedHours: number
  progress: number
  status: TaskStatus
  children: TaskView[]
}

export function checklistProgress(checklist: ChecklistItem[]): number | null {
  if (checklist.length === 0) return null
  return Math.round((checklist.filter((c) => c.done).length / checklist.length) * 100)
}

export function leafProgress(task: Task): number {
  return checklistProgress(task.checklist) ?? task.progress
}

export function weightedProgress(items: { estimatedHours: number; progress: number }[]): number {
  const total = items.reduce((s, i) => s + i.estimatedHours, 0)
  if (total === 0) return 0
  return Math.round(items.reduce((s, i) => s + i.estimatedHours * i.progress, 0) / total)
}

export function derivedParentStatus(children: { status: TaskStatus }[]): TaskStatus {
  if (children.every((c) => c.status === 'DONE')) return 'DONE'
  if (children.every((c) => c.status === 'TODO')) return 'TODO'
  return 'IN_PROGRESS'
}

function toLeafView(t: Task): TaskView {
  return {
    task: t, isParent: false,
    startDate: t.startDate, endDate: t.endDate,
    estimatedHours: t.estimatedHours,
    progress: leafProgress(t),
    status: t.status,
    children: [],
  }
}

export function buildTaskViews(tasks: Task[]): TaskView[] {
  const childrenByParent = new Map<string, Task[]>()
  for (const t of tasks) {
    if (!t.parentTaskId) continue
    const arr = childrenByParent.get(t.parentTaskId) ?? []
    arr.push(t)
    childrenByParent.set(t.parentTaskId, arr)
  }
  return tasks
    .filter((t) => !t.parentTaskId)
    .map((t) => {
      const kids = (childrenByParent.get(t.id) ?? []).map(toLeafView)
      if (kids.length === 0) return toLeafView(t)
      return {
        task: t, isParent: true,
        startDate: kids.map((k) => k.startDate).reduce(minISO),
        endDate: kids.map((k) => k.endDate).reduce(maxISO),
        estimatedHours: kids.reduce((s, k) => s + k.estimatedHours, 0),
        progress: weightedProgress(kids),
        status: derivedParentStatus(kids),
        children: kids,
      }
    })
}

export function flattenViews(views: TaskView[]): TaskView[] {
  return views.flatMap((v) => [v, ...v.children])
}

export function hasEffortVariance(
  task: Pick<Task, 'status' | 'estimatedHours' | 'actualHours'>,
  ratio: number,
): boolean {
  return (
    task.status === 'DONE' &&
    task.actualHours !== undefined &&
    task.actualHours > task.estimatedHours * (1 + ratio)
  )
}
