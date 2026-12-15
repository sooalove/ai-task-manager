import type { AssistantMemory } from './types'

/**
 * 비서의 기억 — 사용자별 localStorage. 공유 데이터가 아니라 개인 편의 상태라
 * 서버에 두지 않고, 실패(시크릿 모드 등)해도 조용히 빈 기억으로 동작한다.
 */

const KEY = (memberId: string) => `ai-task-manager.assistant.${memberId}`
const KEEP_DAYS = 7

export function loadMemory(memberId: string): AssistantMemory | null {
  try {
    const raw = localStorage.getItem(KEY(memberId))
    if (!raw) return null
    const m = JSON.parse(raw) as AssistantMemory
    return {
      knownTaskIds: Array.isArray(m.knownTaskIds) ? m.knownTaskIds : [],
      dismissed: typeof m.dismissed === 'object' && m.dismissed !== null ? m.dismissed : {},
    }
  } catch {
    return null
  }
}

export function saveMemory(memberId: string, memory: AssistantMemory): void {
  try {
    localStorage.setItem(KEY(memberId), JSON.stringify(memory))
  } catch { /* 저장 불가 환경 — 이번 세션 동안만 유지 */ }
}

/** 오래된 확인 기록 정리 — 날짜 키는 지나면 다시 쓸 일이 없다 */
export function pruneDismissed(memory: AssistantMemory, todayISO: string): AssistantMemory {
  const cutoff = new Date(todayISO)
  cutoff.setDate(cutoff.getDate() - KEEP_DAYS)
  const limit = cutoff.toISOString().slice(0, 10)
  const dismissed = Object.fromEntries(
    Object.entries(memory.dismissed).filter(([, at]) => at >= limit))
  return { ...memory, dismissed }
}
