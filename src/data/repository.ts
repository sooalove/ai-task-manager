import type {
  CapacityOverride, FeedbackPost, ID, Member, Part, PartSettings, Task, TaskTemplate,
} from '../types'
import { CYCLE_TYPES } from '../types'

export const SCHEMA_VERSION = 1

export interface AppData {
  schemaVersion: number
  parts: Part[]
  members: Member[]
  tasks: Task[]
  templates: TaskTemplate[]
  capacityOverrides: CapacityOverride[]
  settings: PartSettings[]
  feedback: FeedbackPost[]
  currentPartId?: ID
  currentMemberId?: ID
  loggedInMemberId?: ID
}

export function defaultSettings(partId: ID): PartSettings {
  return {
    partId,
    standardDailyHours: 8,
    overloadThresholdHours: 8,
    idleThresholdHours: 5,
    workingWeekdays: [1, 2, 3, 4, 5],
    holidays: [],
    hourUnit: 0.5,
    varianceThresholdRatio: 0.3,
    dueSoonDays: 1,
    progressLagEnabled: true,
    enabledCycleTypes: [...CYCLE_TYPES],
    cycleGenerationMode: 'MANUAL',
    customFields: [],
  }
}

export function emptyData(): AppData {
  return {
    schemaVersion: SCHEMA_VERSION,
    parts: [], members: [], tasks: [], templates: [],
    capacityOverrides: [], settings: [], feedback: [],
  }
}

export class CorruptDataError extends Error {}

export interface Repository {
  load(): AppData | null
  save(data: AppData): void
}

/** 서버 연결 전까지만 쓰는 임시 저장소 — 브라우저에 앱 데이터를 남기지 않는다 (서버 전용 운영) */
export class MemoryRepository implements Repository {
  private data: AppData | null = null
  load() { return this.data }
  save(d: AppData) { this.data = d }
}
