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
    storage.setItem('part-task-manager', '{{{broken')
    expect(() => new LocalStorageRepository(storage).load()).toThrow(CorruptDataError)
  })

  it('알 수 없는 상위 스키마 버전 → CorruptDataError', () => {
    const storage = mkStorage()
    storage.setItem('part-task-manager', JSON.stringify({ ...emptyData(), schemaVersion: SCHEMA_VERSION + 1 }))
    expect(() => new LocalStorageRepository(storage).load()).toThrow(CorruptDataError)
  })

  it('export → import round-trip, 깨진 JSON은 CorruptDataError', () => {
    const data = { ...emptyData(), parts: [{ id: 'p1', name: 'A', createdAt: 'now' }] }
    expect(importJson(exportJson(data))).toEqual(data)
    expect(() => importJson('not json')).toThrow(CorruptDataError)
  })
})
