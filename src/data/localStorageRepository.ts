import type { AppData, Repository } from './repository'
import { CorruptDataError, emptyData, SCHEMA_VERSION } from './repository'

export const STORAGE_KEY = 'part-task-manager'

export function migrate(raw: unknown): AppData {
  if (typeof raw !== 'object' || raw === null) throw new CorruptDataError('루트가 객체가 아님')
  const data = raw as Partial<AppData>
  if (typeof data.schemaVersion !== 'number' || data.schemaVersion > SCHEMA_VERSION) {
    throw new CorruptDataError('알 수 없는 스키마 버전')
  }
  // 버전 1이 최초. 이후 버전 추가 시: if (data.schemaVersion < 2) { ...단계 변환... }
  if (!Array.isArray(data.parts) || !Array.isArray(data.tasks)) {
    throw new CorruptDataError('필수 콜렉션 누락')
  }
  return { ...emptyData(), ...data, schemaVersion: SCHEMA_VERSION } as AppData
}

export class LocalStorageRepository implements Repository {
  constructor(
    private storage: Storage,
    private key: string = STORAGE_KEY,
  ) {}

  load(): AppData | null {
    const raw = this.storage.getItem(this.key)
    if (raw === null) return null
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new CorruptDataError('JSON 파싱 실패')
    }
    return migrate(parsed)
  }

  save(data: AppData): void {
    this.storage.setItem(this.key, JSON.stringify(data))
  }
}

export function exportJson(data: AppData): string {
  return JSON.stringify(data, null, 2)
}

export function importJson(text: string): AppData {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new CorruptDataError('JSON 파싱 실패')
  }
  return migrate(parsed)
}
