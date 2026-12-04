import { describe, expect, it } from 'vitest'
import type { Task } from '../types'
import {
  buildTaskViews, checklistProgress, derivedParentStatus, flattenViews,
  hasEffortVariance, leafProgress, weightedProgress,
} from './progress'

function mkTask(partial: Partial<Task>): Task {
  return {
    id: 't', partId: 'p', cycleType: 'SINGLE', title: '작업',
    startDate: '2026-12-07', endDate: '2026-12-11',
    status: 'TODO', estimatedHours: 1, progress: 0, checklist: [],
    createdAt: '', updatedAt: '',
    ...partial,
  }
}

describe('progress', () => {
  it('체크리스트 진행률: 3개 중 1개 체크 → 33%', () => {
    expect(checklistProgress([
      { id: 'a', text: '1', done: true },
      { id: 'b', text: '2', done: false },
      { id: 'c', text: '3', done: false },
    ])).toBe(33)
    expect(checklistProgress([])).toBeNull()
  })

  it('leafProgress: 체크리스트 우선, 없으면 수동값', () => {
    expect(leafProgress(mkTask({ progress: 70 }))).toBe(70)
    expect(leafProgress(mkTask({ progress: 70, checklist: [{ id: 'a', text: '1', done: true }, { id: 'b', text: '2', done: false }] }))).toBe(50)
  })

  it('가중 진행률: 2h·100% + 6h·0% → 25% (스펙 §4.1 예시)', () => {
    expect(weightedProgress([
      { estimatedHours: 2, progress: 100 },
      { estimatedHours: 6, progress: 0 },
    ])).toBe(25)
    expect(weightedProgress([])).toBe(0)
  })

  it('상위 상태 파생: 전부 DONE→DONE, 전부 TODO→TODO, 그 외 IN_PROGRESS', () => {
    expect(derivedParentStatus([{ status: 'DONE' }, { status: 'DONE' }])).toBe('DONE')
    expect(derivedParentStatus([{ status: 'TODO' }, { status: 'TODO' }])).toBe('TODO')
    expect(derivedParentStatus([{ status: 'TODO' }, { status: 'DONE' }])).toBe('IN_PROGRESS')
  })

  it('buildTaskViews: 롤업 (기간=하위 min/max, 공수=합, 진행률=가중, 상태=파생)', () => {
    const parent = mkTask({ id: 'P', estimatedHours: 999, progress: 999 as number, startDate: '2026-12-01', endDate: '2026-12-02' })
    const a = mkTask({ id: 'A', parentTaskId: 'P', estimatedHours: 2, progress: 100, status: 'DONE', startDate: '2026-12-07', endDate: '2026-12-08' })
    const b = mkTask({ id: 'B', parentTaskId: 'P', estimatedHours: 6, progress: 0, startDate: '2026-12-09', endDate: '2026-12-10' })
    const views = buildTaskViews([parent, a, b])
    expect(views).toHaveLength(1)
    const v = views[0]
    expect(v.isParent).toBe(true)
    expect(v.startDate).toBe('2026-12-07')
    expect(v.endDate).toBe('2026-12-10')
    expect(v.estimatedHours).toBe(8)
    expect(v.progress).toBe(25)
    expect(v.status).toBe('IN_PROGRESS')
    expect(v.children).toHaveLength(2)
    expect(flattenViews(views)).toHaveLength(3)
  })

  it('하위 없는 TASK는 단일 뷰', () => {
    const views = buildTaskViews([mkTask({ id: 'S', progress: 40 })])
    expect(views[0].isParent).toBe(false)
    expect(views[0].progress).toBe(40)
  })

  it('공수 편차: DONE이고 actual > est×1.3일 때만 true', () => {
    expect(hasEffortVariance({ status: 'DONE', estimatedHours: 1, actualHours: 3 }, 0.3)).toBe(true)
    expect(hasEffortVariance({ status: 'DONE', estimatedHours: 4, actualHours: 5 }, 0.3)).toBe(false)
    expect(hasEffortVariance({ status: 'IN_PROGRESS', estimatedHours: 1, actualHours: 3 }, 0.3)).toBe(false)
    expect(hasEffortVariance({ status: 'DONE', estimatedHours: 1 }, 0.3)).toBe(false)
  })
})
