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

  it('진척 부진: 지난 영업일 기준 — 10일 중 2일 지남(20%) > 진행률 10% → PROGRESS_LAG', () => {
    // 12-07(월)~12-18(금): 영업일 10일. 오늘 12-09(수): 지난 날은 월·화 2일 = 20% (진행 중인 오늘은 제외)
    const t = { startDate: '2026-12-07', endDate: '2026-12-18', progress: 10, status: 'IN_PROGRESS' as const }
    expect(assessRisk(t, '2026-12-09', S)).toEqual(['PROGRESS_LAG'])
    // 진행률 20% 이상이면 지난 경과율(20%)을 넘지 않으므로 해당 없음
    expect(assessRisk({ ...t, progress: 20 }, '2026-12-09', S)).toEqual([])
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

describe('risk — 오늘 시작하는 짧은 TASK는 경고가 아니다', () => {
  it('오늘 시작해 오늘 끝나는 하루짜리는 마감임박·지연 둘 다 아니다', () => {
    const t = { startDate: '2026-12-09', endDate: '2026-12-09', progress: 0, status: 'TODO' as const }
    expect(assessRisk(t, '2026-12-09', S)).toEqual([])
  })

  it('오늘 시작하는 TASK는 마감이 내일(D-1)이어도 첫날은 경고가 아니다', () => {
    const t = { startDate: '2026-12-09', endDate: '2026-12-10', progress: 0, status: 'TODO' as const }
    expect(assessRisk(t, '2026-12-09', S)).toEqual([])
  })

  it('하루짜리도 마감을 넘기면 마감임박·지연으로 표시된다', () => {
    const t = { startDate: '2026-12-08', endDate: '2026-12-08', progress: 50, status: 'IN_PROGRESS' as const }
    const r = assessRisk(t, '2026-12-09', S)
    expect(r).toContain('DUE_SOON')
    expect(r).toContain('PROGRESS_LAG') // 기간이 다 지났으니 경과 100% > 50%
  })

  it('이틀짜리의 둘째 날: 지난 1일(50%) > 진행률 0% → 지연, 마감 당일이므로 임박', () => {
    const t = { startDate: '2026-12-08', endDate: '2026-12-09', progress: 0, status: 'IN_PROGRESS' as const }
    const r = assessRisk(t, '2026-12-09', S)
    expect(r).toContain('DUE_SOON')
    expect(r).toContain('PROGRESS_LAG')
  })
})
