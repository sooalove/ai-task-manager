import { describe, expect, it } from 'vitest'
import { CorruptDataError, emptyData, SCHEMA_VERSION } from './repository'
import { exportJson, importJson, LocalStorageRepository } from './localStorageRepository'

function mkStorage(): Storage {
  const map = new Map<string, string>()
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    get length() { return map.size },
  } as Storage
}

describe('LocalStorageRepository', () => {
  it('비어 있으면 null', () => {
    expect(new LocalStorageRepository(mkStorage()).load()).toBeNull()
  })

  it('save → load round-trip', () => {
    const repo = new LocalStorageRepository(mkStorage())
    const data = { ...emptyData(), parts: [{ id: 'p1', name: '데이터파트', createdAt: 'now' }] }
    repo.save(data)
    expect(repo.load()).toEqual(data)
  })

  it('JSON 파싱 실패 → CorruptDataError (빈 상태로 덮어쓰지 않도록 호출자에 알림)', () => {
    const storage = mkStorage()
    storage.setItem('ai-task-manager', '{{{broken')
    expect(() => new LocalStorageRepository(storage).load()).toThrow(CorruptDataError)
  })

  it('알 수 없는 상위 스키마 버전 → CorruptDataError', () => {
    const storage = mkStorage()
    storage.setItem('ai-task-manager', JSON.stringify({ ...emptyData(), schemaVersion: SCHEMA_VERSION + 1 }))
    expect(() => new LocalStorageRepository(storage).load()).toThrow(CorruptDataError)
  })

  it('export → import round-trip, 깨진 JSON은 CorruptDataError', () => {
    const data = { ...emptyData(), parts: [{ id: 'p1', name: 'A', createdAt: 'now' }] }
    expect(importJson(exportJson(data))).toEqual(data)
    expect(() => importJson('not json')).toThrow(CorruptDataError)
  })
})

describe('기존 저장 데이터 마이그레이션', () => {
  it('customFields 없는 옛 설정을 빈 배열로 채운다', () => {
    const storage = mkStorage()
    const legacySettings = {
      partId: 'p1', standardDailyHours: 8, overloadThresholdHours: 8, idleThresholdHours: 5,
      workingWeekdays: [1, 2, 3, 4, 5], holidays: [], hourUnit: 0.5,
      varianceThresholdRatio: 0.3, dueSoonDays: 1, progressLagEnabled: true,
      enabledCycleTypes: ['SINGLE'], cycleGenerationMode: 'MANUAL',
      // customFields 없음 (구 버전 데이터)
    }
    storage.setItem('ai-task-manager', JSON.stringify({
      ...emptyData(),
      parts: [{ id: 'p1', name: '데이터파트', createdAt: 'now' }],
      settings: [legacySettings],
    }))
    const loaded = new LocalStorageRepository(storage).load()!
    expect(loaded.settings[0].customFields).toEqual([])
  })

  it('누락된 콜렉션(members/templates 등)도 빈 배열로 복구한다', () => {
    const storage = mkStorage()
    storage.setItem('ai-task-manager', JSON.stringify({
      schemaVersion: 1, parts: [], tasks: [],
    }))
    const loaded = new LocalStorageRepository(storage).load()!
    expect(loaded.members).toEqual([])
    expect(loaded.templates).toEqual([])
    expect(loaded.capacityOverrides).toEqual([])
    expect(loaded.settings).toEqual([])
  })

  it('feedback(개선 요청 게시판) 없는 옛 데이터를 빈 배열로 채운다', () => {
    const storage = mkStorage()
    const legacy: Record<string, unknown> = {
      ...emptyData(),
      parts: [{ id: 'p1', name: '데이터파트', createdAt: 'now' }],
    }
    delete legacy.feedback // 게시판 도입 전 데이터
    storage.setItem('ai-task-manager', JSON.stringify(legacy))
    const loaded = new LocalStorageRepository(storage).load()!
    expect(loaded.feedback).toEqual([])
  })
})


describe('plannedStarts·workLog 정규화 (2차 진단 P3-⑬)', () => {
  it('plannedStarts의 형식 위반 값은 버리고, 철회된 workLog 필드는 제거한다', () => {
    const storage = mkStorage()
    const task = {
      id: 't1', partId: 'p1', cycleType: 'SINGLE', title: 't',
      startDate: '2026-12-07', endDate: '2026-12-08', status: 'TODO',
      estimatedHours: 1, progress: 0, checklist: [], createdAt: '', updatedAt: '',
      plannedStarts: { '2026-12-07': '09:00', '2026-12-08': 930, bad: '25:99' },
      workLog: { '2026-12-07': 2 },
    }
    storage.setItem('ai-task-manager', JSON.stringify({ ...emptyData(), tasks: [task] }))
    const loaded = new LocalStorageRepository(storage).load()!
    expect(loaded.tasks[0].plannedStarts).toEqual({ '2026-12-07': '09:00' })
    expect((loaded.tasks[0] as unknown as Record<string, unknown>).workLog).toBeUndefined()
  })
})

describe('필요사항 병합 (상세내용으로)', () => {
  it('옛 문서의 prerequisites가 description 앞에 합쳐진다', () => {
    const storage = mkStorage()
    storage.setItem('ai-task-manager', JSON.stringify({
      ...emptyData(),
      tasks: [{
        id: 't1', partId: 'p1', cycleType: 'SINGLE', title: 't',
        startDate: '2026-12-07', endDate: '2026-12-08', status: 'TODO',
        estimatedHours: 1, progress: 0, checklist: [], createdAt: '', updatedAt: '',
        prerequisites: 'DW 권한', description: '본문',
      }],
    }))
    const loaded = new LocalStorageRepository(storage).load()!
    expect(loaded.tasks[0].description).toBe('## 필요 사항\n\nDW 권한\n\n본문')
    expect((loaded.tasks[0] as unknown as Record<string, unknown>).prerequisites).toBeUndefined()
  })
})
