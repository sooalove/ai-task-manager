import { describe, expect, it } from 'vitest'
import { ruleEngine } from './engine'
import type { AssistantInput, AssistantTaskView } from './types'

// 오늘 = 2026-12-09 (수) 10:30
const TODAY = '2026-12-09'

let seq = 0
const mk = (over: Record<string, unknown>): AssistantTaskView => {
  const { id, title, assigneeId, updatedAt, ...rest } = over
  seq += 1
  return {
    task: {
      id: (id as string) ?? `t${seq}`,
      title: (title as string) ?? `TASK${seq}`,
      assigneeId: assigneeId as string | undefined,
      updatedAt: updatedAt as string | undefined,
    },
    startDate: TODAY, endDate: TODAY,
    status: 'TODO', estimatedHours: 2, progress: 0, isParent: false,
    ...(rest as Partial<AssistantTaskView>),
  } as AssistantTaskView
}

const input = (over: Partial<AssistantInput> = {}): AssistantInput => ({
  memberId: 'me',
  todayISO: TODAY,
  minutesOfDay: 10 * 60 + 30,
  leaves: [],
  settings: {
    workingWeekdays: [1, 2, 3, 4, 5], holidays: [],
    dueSoonDays: 1, progressLagEnabled: true, standardDailyHours: 8,
  },
  memory: { knownTaskIds: [], dismissed: {} },
  ...over,
})

const byKey = <T extends { key: string }>(advices: T[], prefix: string) =>
  advices.filter((a) => a.key.startsWith(prefix))

describe('비서 엔진 — 오늘 브리핑', () => {
  it('오늘 할 일 건수와 분량을 브리핑한다', () => {
    const leaves = [
      mk({ assigneeId: 'me', estimatedHours: 3 }),
      mk({ assigneeId: 'me', estimatedHours: 2, status: 'IN_PROGRESS', progress: 50 }),
      mk({ assigneeId: 'other' }), // 남의 일은 브리핑에 안 넣는다
    ]
    const advices = ruleEngine.evaluate(input({ leaves, memory: { knownTaskIds: ['t1', 't2', 't3'], dismissed: {} } }))
    const brief = byKey(advices, 'brief-')[0]
    expect(brief).toBeDefined()
    expect(brief.lines.join(' ')).toContain('2건')
    expect(brief.lines.join(' ')).toContain('5.0h')
  })

  it('한 번 확인(dismiss)한 브리핑은 같은 날 다시 나오지 않는다', () => {
    const leaves = [mk({ assigneeId: 'me' })]
    const advices = ruleEngine.evaluate(input({
      leaves,
      memory: { knownTaskIds: ['t1'], dismissed: { [`brief-${TODAY}`]: TODAY } },
    }))
    expect(byKey(advices, 'brief-')).toHaveLength(0)
  })
})

describe('비서 엔진 — 지연 방지 넛지', () => {
  it('마감이 임박한 내 TASK를 콕 집어 알려준다', () => {
    const leaves = [mk({ id: 'risk1', assigneeId: 'me', title: '정산 보고', startDate: '2026-12-07', endDate: '2026-12-10', status: 'IN_PROGRESS', progress: 90 })]
    const advices = ruleEngine.evaluate(input({ leaves, memory: { knownTaskIds: ['risk1'], dismissed: {} } }))
    const nudges = byKey(advices, 'risk-')
    expect(nudges).toHaveLength(1)
    expect(nudges[0].title).toContain('정산 보고')
    expect(nudges[0].taskIds).toEqual(['risk1'])
  })

  it('다른 사람 TASK에는 넛지하지 않는다 (개인 비서)', () => {
    const leaves = [mk({ assigneeId: 'other', startDate: '2026-12-07', endDate: '2026-12-08' })]
    const advices = ruleEngine.evaluate(input({ leaves }))
    expect(byKey(advices, 'risk-')).toHaveLength(0)
  })
})

describe('비서 엔진 — 새 배정 알림', () => {
  it('모르는 사이 배정된 TASK를 알려준다', () => {
    const leaves = [mk({ id: 'new1', assigneeId: 'me', title: '급한 추출 요청' })]
    const advices = ruleEngine.evaluate(input({ leaves, memory: { knownTaskIds: [], dismissed: {} } }))
    const alerts = byKey(advices, 'assigned-')
    expect(alerts).toHaveLength(1)
    expect(alerts[0].title).toContain('새로 배정')
    expect(alerts[0].lines.join(' ')).toContain('급한 추출 요청')
  })

  it('이미 아는 TASK는 다시 알리지 않는다', () => {
    const leaves = [mk({ id: 'old1', assigneeId: 'me' })]
    const advices = ruleEngine.evaluate(input({ leaves, memory: { knownTaskIds: ['old1'], dismissed: {} } }))
    expect(byKey(advices, 'assigned-')).toHaveLength(0)
  })
})

describe('비서 엔진 — 퇴근 전 브리핑', () => {
  const leaves = [
    mk({ id: 'done1', assigneeId: 'me', status: 'DONE', progress: 100, updatedAt: `${TODAY}T15:00:00Z` }),
    mk({ id: 'tomorrow1', assigneeId: 'me', title: '내일 점검', startDate: '2026-12-10', endDate: '2026-12-10', estimatedHours: 4 }),
  ]
  const memory = { knownTaskIds: ['done1', 'tomorrow1'], dismissed: {} }

  it('업무 종료 1시간 전부터 오늘 요약·내일 예정을 브리핑한다', () => {
    const advices = ruleEngine.evaluate(input({ leaves, memory, minutesOfDay: 17 * 60 + 10 }))
    const evening = byKey(advices, 'evening-')[0]
    expect(evening).toBeDefined()
    expect(evening.lines.join(' ')).toContain('완료 1건')
    expect(evening.lines.join(' ')).toContain('내일 점검')
  })

  it('낮에는 퇴근 브리핑이 나오지 않는다', () => {
    const advices = ruleEngine.evaluate(input({ leaves, memory, minutesOfDay: 14 * 60 }))
    expect(byKey(advices, 'evening-')).toHaveLength(0)
  })
})
