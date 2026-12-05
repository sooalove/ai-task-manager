export type ID = string

export const CYCLE_TYPES = [
  'SINGLE', 'DAILY', 'WEEKLY', 'MONTHLY',
  'QUARTERLY', 'SEMI_ANNUAL', 'ANNUAL', 'ONGOING',
] as const
export type CycleType = (typeof CYCLE_TYPES)[number]

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE'

export interface Part {
  id: ID
  name: string
  createdAt: string
}

export interface Member {
  id: ID
  partId: ID
  name: string
  role: 'LEADER' | 'MEMBER'
  passwordHash?: string // 간이 로그인용 SHA-256 (보안 아님 — 실수 방지 수준)
}

export interface CustomFieldOption {
  id: ID
  label: string
}

export interface CustomField {
  id: ID
  name: string
  options: CustomFieldOption[]
  isHeader: boolean // TASK 구분 기준 — 제목 앞에 표시하고 정렬 기준으로 쓸 수 있음
}

export interface ChecklistItem {
  id: ID
  text: string
  done: boolean
}

export interface Task {
  id: ID
  partId: ID
  parentTaskId?: ID // 있으면 하위 TASK (최대 2단계)
  templateId?: ID
  cycleType: CycleType // 하위 TASK는 상위 값을 상속해 저장
  title: string
  description?: string
  prerequisites?: string
  assigneeId?: ID
  startDate: string // 'yyyy-MM-dd'
  endDate: string
  status: TaskStatus
  estimatedHours: number
  actualHours?: number
  progress: number // 0~100 수동값. 체크리스트/롤업이 있으면 파생값이 우선
  checklist: ChecklistItem[]
  customFields?: Record<ID, ID> // 속성 id → 선택한 옵션 id
  createdAt: string
  updatedAt: string
}

export interface TemplateChecklistItem {
  text: string
}

export interface TemplateChild {
  title: string
  description?: string
  prerequisites?: string
  estimatedHours: number
  checklist: TemplateChecklistItem[]
  defaultAssigneeId?: ID
}

export interface TaskTemplate {
  id: ID
  partId: ID
  cycleType: Exclude<CycleType, 'SINGLE'>
  title: string
  description?: string
  prerequisites?: string
  estimatedHours: number
  checklist: TemplateChecklistItem[]
  children: TemplateChild[]
  defaultAssigneeId?: ID
  lastGeneratedPeriodKey?: string
  updatedAt: string
}

export type CapacityLabel = '연차' | '반차' | '기타'

export interface CapacityOverride {
  id: ID
  partId: ID
  memberId: ID
  date: string
  availableHours: number
  label: CapacityLabel
}

export interface PartSettings {
  partId: ID
  standardDailyHours: number // 기본 8
  overloadThresholdHours: number // 기본 8 (초과 시 🔴)
  idleThresholdHours: number // 기본 5 (미만 시 🟡)
  workingWeekdays: number[] // 0=일 ~ 6=토, 기본 [1,2,3,4,5]
  holidays: string[]
  hourUnit: number // 기본 0.5
  varianceThresholdRatio: number // 기본 0.3
  dueSoonDays: number // 기본 1
  progressLagEnabled: boolean // 기본 true
  enabledCycleTypes: CycleType[]
  cycleGenerationMode: 'MANUAL'
  customFields: CustomField[]
}
