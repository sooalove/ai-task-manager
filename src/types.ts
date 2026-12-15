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
  /** 사번 6자리 — 계정의 필수 정보(식별 키는 id). 이름 변경·동명이인과 무관하게 사람을 가리킨다 */
  employeeNo?: string
  role: 'LEADER' | 'MEMBER'
  passwordHash?: string // 단독 모드 전용 간이 해시 (서버 모드에서는 서버가 보관)
  /** 초기 비밀번호 상태 — 첫 로그인에서 반드시 바꿔야 한다 */
  mustChangePassword?: boolean
  /** 서버 모드에서 내려오는 비밀번호 설정 여부 */
  hasPassword?: boolean
}

// 구글 캘린더식 반복 규칙 — 주기(cycleType)의 단위를 interval 배수로 반복
export type RecurrenceEnd =
  | { type: 'NONE' } // 없음 (12개월치 선생성)
  | { type: 'UNTIL'; date: string } // 날짜까지 ('yyyy-MM-dd', 시작일 기준 포함)
  | { type: 'COUNT'; count: number } // 다음 N회 반복

export interface RecurrenceRule {
  interval: number // 매 N 단위 (기본 1)
  weekdays?: number[] // WEEKLY 전용 반복 요일 (0=일 ~ 6=토)
  end: RecurrenceEnd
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
  assigneeId?: ID
  startDate: string // 'yyyy-MM-dd'
  endDate: string
  status: TaskStatus
  estimatedHours: number
  actualHours?: number
  progress: number // 0~100 수동값. 체크리스트/롤업이 있으면 파생값이 우선
  /** 일 뷰 시간대 배치 ('yyyy-MM-dd' → 'HH:mm' 시작 시각). 블록 길이는 하루 분량에서 파생 */
  plannedStarts?: Record<string, string>
  checklist: ChecklistItem[]
  customFields?: Record<ID, ID> // 속성 id → 선택한 옵션 id
  seriesId?: ID // 반복 설정으로 함께 생성된 시리즈 식별자
  recurrence?: RecurrenceRule // 생성 시 적용된 반복 규칙 (기록용)
  createdAt: string
  updatedAt: string
}

export interface TemplateChecklistItem {
  text: string
}

export interface TemplateChild {
  title: string
  description?: string
  estimatedHours: number
  checklist: TemplateChecklistItem[]
  defaultAssigneeId?: ID
}

// 템플릿 변경 이력 한 줄 — 누가·언제·무엇을 바꿨는가
export interface TemplateRevision {
  version: number
  at: string // ISO 일시
  byMemberId?: ID
  byName: string // 당시 이름 (구성원이 지워져도 남도록 스냅샷)
  action: 'CREATED' | 'EDITED' | 'REFINED_FROM_TASK' | 'IMPORTED_FROM_TASK'
  changes: string[] // 사람이 읽는 변경 요약
  sourceTaskId?: ID // TASK에서 반영된 경우
}

export interface TaskTemplate {
  id: ID
  partId: ID
  cycleType: Exclude<CycleType, 'SINGLE'>
  title: string
  description?: string
  estimatedHours: number
  checklist: TemplateChecklistItem[]
  children: TemplateChild[]
  defaultAssigneeId?: ID
  lastGeneratedPeriodKey?: string
  version: number // 1부터 증가
  history: TemplateRevision[] // 최신이 앞
  updatedAt: string
}

// ── 개선 요청 게시판 (기능개선·오류 수집)
export const FEEDBACK_STATUSES = ['REQUESTED', 'PLANNED', 'APPLIED', 'CLOSED'] as const
/** 요청 → 적용 대상 → 적용, 또는 종료 */
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number]

export type FeedbackCategory = 'IMPROVEMENT' | 'BUG'

export interface FeedbackReply {
  id: ID
  authorId?: ID
  authorName: string // 당시 이름 스냅샷 (구성원이 지워져도 남도록)
  body: string
  createdAt: string
  /** 작성 후 고쳐졌으면 그 시각 — '(수정됨)' 표시용 */
  editedAt?: string
}

export interface FeedbackPost {
  id: ID
  partId: ID
  category: FeedbackCategory
  title: string
  body: string
  status: FeedbackStatus
  authorId?: ID
  authorName: string
  replies: FeedbackReply[]
  createdAt: string
  updatedAt: string
  /** 본문·제목이 고쳐졌으면 그 시각 — '(수정됨)' 표시용 */
  editedAt?: string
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
  /** 신규 TASK의 상세 내용에 기본으로 채워 넣는 마크다운 템플릿 (파트 공통 양식) */
  taskDescriptionTemplate?: string
}
