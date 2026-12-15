import type { AppData, Repository } from './repository'
import { CorruptDataError, defaultSettings, emptyData, SCHEMA_VERSION } from './repository'

export const STORAGE_KEY = 'ai-task-manager'
export const LEGACY_STORAGE_KEY = 'part-task-manager' // 이름 변경 전 키 — 처음 한 번 이어받는다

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
  // 옛 데이터에 없는 필드를 기본값으로 채운다 (스키마는 그대로, 필드만 추가된 경우)
  const base = emptyData()
  const merged = { ...base, ...data, schemaVersion: SCHEMA_VERSION } as AppData
  return {
    ...merged,
    members: Array.isArray(merged.members) ? merged.members : [],
    templates: (Array.isArray(merged.templates) ? merged.templates : []).map((t) => ({
      ...t,
      children: Array.isArray(t.children) ? t.children : [],
      version: typeof t.version === 'number' ? t.version : 1,
      history: Array.isArray(t.history) ? t.history : [],
    })),
    capacityOverrides: Array.isArray(merged.capacityOverrides) ? merged.capacityOverrides : [],
    feedback: (Array.isArray(merged.feedback) ? merged.feedback : []).map((f) => ({
      ...f,
      replies: Array.isArray(f.replies) ? f.replies : [],
    })),
    settings: (Array.isArray(merged.settings) ? merged.settings : []).map((s) => ({
      ...defaultSettings(s.partId),
      ...s,
      customFields: Array.isArray(s.customFields) ? s.customFields : [],
    })),
    tasks: merged.tasks.map((t) => {
      // plannedStarts 정규화('HH:mm'만 유지) + 철회된 workLog·필요사항 잔존 필드 처리
      const ps = Object.entries((t as { plannedStarts?: Record<string, unknown> }).plannedStarts ?? {})
        .filter((e): e is [string, string] => typeof e[1] === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(e[1]))
      const { workLog: _dropped, prerequisites, ...rest } =
        t as typeof t & { workLog?: unknown; prerequisites?: unknown }
      // 옛 '필요 사항'은 잃지 않도록 상세내용 앞에 섹션으로 병합한다
      const pre = typeof prerequisites === 'string' ? prerequisites.trim() : ''
      const description = pre
        ? (rest.description?.trim() ? `## 필요 사항\n\n${pre}\n\n${rest.description}` : `## 필요 사항\n\n${pre}`)
        : rest.description
      return {
        ...rest,
        description,
        checklist: Array.isArray(t.checklist) ? t.checklist : [],
        plannedStarts: ps.length > 0 ? Object.fromEntries(ps) : undefined,
      }
    }),
  }
}

export class LocalStorageRepository implements Repository {
  constructor(
    private storage: Storage,
    private key: string = STORAGE_KEY,
  ) {}

  load(): AppData | null {
    let raw = this.storage.getItem(this.key)
    if (raw === null && this.key === STORAGE_KEY) {
      // part-task-manager 시절 데이터를 새 키로 승계
      const legacy = this.storage.getItem(LEGACY_STORAGE_KEY)
      if (legacy !== null) {
        this.storage.setItem(this.key, legacy)
        this.storage.removeItem(LEGACY_STORAGE_KEY)
        raw = legacy
      }
    }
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
