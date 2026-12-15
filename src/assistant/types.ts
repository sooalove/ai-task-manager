import type { CareSettings, CareView } from '../domain/care'
import type { ID } from '../types'

/**
 * 업무 비서 엔진의 계약 — UI·스토어와 분리된 독립 모듈.
 * 입력(AssistantInput)과 출력(AssistantAdvice)만 맞추면 엔진을 통째로 바꿀 수 있다.
 * 지금은 룰 기반(ruleEngine), 추후 같은 계약의 AI 엔진으로 교체한다.
 */

export interface AssistantTaskView extends CareView {
  task: CareView['task'] & { updatedAt?: string; createdAt?: string }
  actualHours?: number
}

export interface AssistantSettings extends CareSettings {
  /** 업무 종료 시각 (0~23시) — 미지정 시 18시. 퇴근 전 브리핑 기준 */
  workdayEndHour?: number
}

/** 비서가 기억하는 것 — 사용자별로 브라우저에 보관한다 */
export interface AssistantMemory {
  /** 이미 보여 준(알고 있는) 내 TASK id — 새 배정 감지 기준 */
  knownTaskIds: string[]
  /** 확인 처리한 조언 key → 확인한 날짜 */
  dismissed: Record<string, string>
}

export interface AssistantInput {
  memberId: ID
  todayISO: string
  /** 자정 기준 경과 분 — 시간대 룰(퇴근 전 브리핑)용 */
  minutesOfDay: number
  /** 파트 전체 리프 TASK (내 것 선별은 엔진이 한다) */
  leaves: AssistantTaskView[]
  settings: AssistantSettings
  memory: AssistantMemory
}

export interface AssistantAdvice {
  /** 확인(dismiss)·중복 제거 키 — 날짜가 포함되면 다음 날 다시 활성화된다 */
  key: string
  kind: 'briefing' | 'alert' | 'nudge'
  icon: string
  title: string
  lines: string[]
  /** 관련 TASK — UI가 바로가기 등에 쓴다 */
  taskIds?: ID[]
  /** 낮을수록 위에 보여 준다 */
  priority: number
}

export interface AssistantEngine {
  evaluate(input: AssistantInput): AssistantAdvice[]
}
