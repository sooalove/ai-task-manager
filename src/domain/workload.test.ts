import { describe, expect, it } from 'vitest'
import type { CapacityOverride, PartSettings, Task } from '../types'
import { buildTaskViews } from './progress'
import { dailyHoursForTask, judgeLoad, memberDayLoads, weeklySummary } from './workload'

const SETTINGS: PartSettings = {
  partId: 'p', standardDailyHours: 8, overloadThresholdHours: 8, idleThresholdHours: 5,
  workingWeekdays: [1, 2, 3, 4, 5], holidays: [], hourUnit: 0.5,
  varianceThresholdRatio: 0.3, dueSoonDays: 1, progressLagEnabled: true,
  enabledCycleTypes: ['SINGLE', 'WEEKLY'], cycleGenerationMode: 'MANUAL', customFields: [],
}
const WEEK = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']

function mkTask(partial: Partial<Task>): Task {
  return {
    id: Math.random().toString(36).slice(2), partId: 'p', cycleType: 'SINGLE', title: '작업',
    assigneeId: 'm1', startDate: '2026-12-07', endDate: '2026-12-11',
    status: 'IN_PROGRESS', estimatedHours: 10, progress: 0, checklist: [],
    createdAt: '', updatedAt: '',
    ...partial,
  }
}

describe('workload', () => {
  it('균등 배분: 10h ÷ 5영업일 = 일 2h', () => {
    const { dates, hoursPerDay } = dailyHoursForTask(
      { startDate: '2026-12-07', endDate: '2026-12-11', estimatedHours: 10 }, SETTINGS)
    expect(dates).toEqual(WEEK)
    expect(hoursPerDay).toBe(2)
  })

  it('영업일 0일이면 시작일에 전량 배분', () => {
    // 12-12(토)~12-13(일)
    const { dates, hoursPerDay } = dailyHoursForTask(
      { startDate: '2026-12-12', endDate: '2026-12-13', estimatedHours: 3 }, SETTINGS)
    expect(dates).toEqual(['2026-12-12'])
    expect(hoursPerDay).toBe(3)
  })

  it('판정: 8h 기준 초과 🔴 / 5~8h 🟢 / 5h 미만 🟡', () => {
    expect(judgeLoad(9.5, 8, SETTINGS)).toBe('OVERLOAD')
    expect(judgeLoad(8, 8, SETTINGS)).toBe('OK')
    expect(judgeLoad(5, 8, SETTINGS)).toBe('OK')
    expect(judgeLoad(4.9, 8, SETTINGS)).toBe('IDLE')
  })

  it('반차(4h) 날은 비율로 판정: 5h 배정이면 과부하', () => {
    // 과부하 경계 = 4h × (8/8) = 4h → 5h는 OVERLOAD
    expect(judgeLoad(5, 4, SETTINGS)).toBe('OVERLOAD')
    // 여유 경계 = 4h × (5/8) = 2.5h → 2h는 IDLE
    expect(judgeLoad(2, 4, SETTINGS)).toBe('IDLE')
  })

  it('memberDayLoads: 담당 TASK 합산 + 반차 반영', () => {
    const views = buildTaskViews([
      mkTask({ estimatedHours: 10 }), // 일 2h
      mkTask({ estimatedHours: 20 }), // 일 4h → 합 6h
    ])
    const overrides: CapacityOverride[] = [
      { id: 'c1', partId: 'p', memberId: 'm1', date: '2026-12-09', availableHours: 4, label: '반차' },
    ]
    const loads = memberDayLoads({
      memberId: 'm1', views, dates: WEEK, overrides, settings: SETTINGS, todayISO: '2026-12-07',
    })
    expect(loads[0]).toMatchObject({ date: '2026-12-07', hours: 6, availableHours: 8, status: 'OK' })
    // 수요일: 6h 부하, 가용 4h → 과부하, 라벨 표시
    expect(loads[2]).toMatchObject({ date: '2026-12-09', hours: 6, availableHours: 4, status: 'OVERLOAD', capacityLabel: '반차' })
  })

  it('DONE TASK는 내일 이후 부하에서 제외', () => {
    const views = buildTaskViews([mkTask({ estimatedHours: 10, status: 'DONE' })])
    const loads = memberDayLoads({
      memberId: 'm1', views, dates: WEEK, overrides: [], settings: SETTINGS, todayISO: '2026-12-09',
    })
    expect(loads[2].hours).toBe(2) // 오늘(12-09)까지는 유지
    expect(loads[3].hours).toBe(0) // 내일(12-10)부터 제외
  })

  it('상위 TASK 자체는 집계하지 않고 하위(leaf)만 합산한다', () => {
    const parent = mkTask({ id: 'P', estimatedHours: 999 })
    const child = mkTask({ id: 'C', parentTaskId: 'P', estimatedHours: 10 })
    const loads = memberDayLoads({
      memberId: 'm1', views: buildTaskViews([parent, child]), dates: WEEK,
      overrides: [], settings: SETTINGS, todayISO: '2026-12-07',
    })
    expect(loads[0].hours).toBe(2) // 10h ÷ 5일, 상위 999h는 무시
  })

  it('weeklySummary: 합계와 대표 상태 (과부하 하루라도 있으면 🔴)', () => {
    const loads = [
      { date: '2026-12-07', hours: 9, availableHours: 8, status: 'OVERLOAD' as const },
      { date: '2026-12-08', hours: 2, availableHours: 8, status: 'IDLE' as const },
      { date: '2026-12-13', hours: 0, availableHours: 8, status: 'IDLE' as const }, // 일요일 → 제외
    ]
    const sum = weeklySummary(loads, SETTINGS)
    expect(sum.totalHours).toBe(11)
    expect(sum.status).toBe('OVERLOAD')
  })
})
