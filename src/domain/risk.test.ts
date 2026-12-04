import { describe, expect, it } from 'vitest'
import { assessRisk, isAtRisk, type RiskSettings } from './risk'

const S: RiskSettings = {
  workingWeekdays: [1, 2, 3, 4, 5], holidays: [],
  dueSoonDays: 1, progressLagEnabled: true,
}

describe('risk', () => {
  it('DONE은 어떤 조건에서도 지연이 아니다', () => {
    expect(assessRisk(
      { startDate: '2026-12-07', endDate: '2026-12-08', progress: 0, status: 'DONE' },
      '2026-12-09', S,
    )).toEqual([])
  })

  it('마감 임박: D-1 전일·당일·초과 모두 DUE_SOON', () => {
    const t = { startDate: '2026-12-07', endDate: '2026-12-10', progress: 90, status: 'IN_PROGRESS' as const }
    expect(assessRisk(t, '2026-12-08', S)).toEqual([]) // D-2
    expect(assessRisk(t, '2026-12-09', S)).toContain('DUE_SOON') // D-1
    expect(assessRisk(t, '2026-12-10', S)).toContain('DUE_SOON') // 당일
    expect(assessRisk(t, '2026-12-11', S)).toContain('DUE_SOON') // 마감 초과
  })

  it('진척 부진: 10영업일 중 3일 경과(30%) > 진행률 20% → PROGRESS_LAG', () => {
    // 12-07(월)~12-18(금): 영업일 10일. 오늘 12-09(수): 경과 3일 = 30%
    const t = { startDate: '2026-12-07', endDate: '2026-12-18', progress: 20, status: 'IN_PROGRESS' as const }
    expect(assessRisk(t, '2026-12-09', S)).toEqual(['PROGRESS_LAG'])
    // 진행률 30% 이상이면 경과율(30%)을 넘지 않으므로 해당 없음
    expect(assessRisk({ ...t, progress: 30 }, '2026-12-09', S)).toEqual([])
  })

  it('시작일 전에는 진척 부진이 발동하지 않는다', () => {
    const t = { startDate: '2026-12-10', endDate: '2026-12-18', progress: 0, status: 'TODO' as const }
    expect(assessRisk(t, '2026-12-08', S)).toEqual([])
  })

  it('progressLagEnabled=false면 진척 부진을 끈다', () => {
    const t = { startDate: '2026-12-07', endDate: '2026-12-18', progress: 0, status: 'IN_PROGRESS' as const }
    expect(assessRisk(t, '2026-12-09', { ...S, progressLagEnabled: false })).toEqual([])
  })

  it('isAtRisk는 사유가 하나라도 있으면 true', () => {
    const t = { startDate: '2026-12-07', endDate: '2026-12-10', progress: 0, status: 'TODO' as const }
    expect(isAtRisk(t, '2026-12-09', S)).toBe(true)
  })
})
