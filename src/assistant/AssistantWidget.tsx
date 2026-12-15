import { useEffect, useState } from 'react'
import { buildTaskViews, flattenViews } from '../domain/progress'
import { partData, useAppStore } from '../store/useAppStore'
import { todayISO } from '../ui/format'
import { ruleEngine } from './engine'
import { loadMemory, pruneDismissed, saveMemory } from './memory'
import type { AssistantAdvice, AssistantMemory } from './types'

/**
 * 우하단 플로팅 비서 — 엔진(ruleEngine)의 조언을 보여 주고 확인을 기억할 뿐,
 * 판단은 전부 엔진이 한다. 엔진이 AI로 바뀌어도 이 위젯은 그대로다.
 */

const KIND_TONE: Record<AssistantAdvice['kind'], string> = {
  alert: 'border-doing-text/30 bg-doing/5',
  briefing: 'border-line bg-sunken/50',
  nudge: 'border-load-over/30 bg-load-over/5',
}

export function AssistantWidget() {
  const store = useAppStore()
  const { data } = store
  const me = data.members.find((m) => m.id === data.loggedInMemberId)
  const [open, setOpen] = useState(false)
  const [, setMemTick] = useState(0) // 기억 변경 후 리렌더용
  // 시간대 룰(퇴근 전 브리핑)이 제때 뜨도록 1분마다 다시 평가한다
  const [, setClockTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setClockTick((x) => x + 1), 60_000)
    return () => clearInterval(t)
  }, [])

  // 첫 실행이면 지금 있는 내 TASK를 조용히 기준선으로 — 알림 폭탄 방지
  const myIdsNow = me
    ? data.tasks.filter((t) => t.partId === me.partId && t.assigneeId === me.id).map((t) => t.id)
    : []
  useEffect(() => {
    if (me && !loadMemory(me.id)) {
      saveMemory(me.id, { knownTaskIds: myIdsNow, dismissed: {} })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id])

  if (!me) return null
  const today = todayISO()
  const { settings } = partData(data)
  const memory: AssistantMemory =
    loadMemory(me.id) ?? { knownTaskIds: myIdsNow, dismissed: {} }

  const now = new Date()
  const leaves = flattenViews(buildTaskViews(data.tasks.filter((t) => t.partId === me.partId)))
  const advices = ruleEngine.evaluate({
    memberId: me.id,
    todayISO: today,
    minutesOfDay: now.getHours() * 60 + now.getMinutes(),
    leaves,
    settings,
    memory,
  })

  const dismiss = (a: AssistantAdvice) => {
    const next = pruneDismissed({
      knownTaskIds: a.key.startsWith('assigned-')
        ? [...new Set([...memory.knownTaskIds, ...(a.taskIds ?? [])])]
        : memory.knownTaskIds,
      dismissed: { ...memory.dismissed, [a.key]: today },
    }, today)
    saveMemory(me.id, next)
    setMemTick((t) => t + 1)
  }

  return (
    <>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label="업무 비서"
        title="업무 비서 — 오늘 브리핑·지연 방지·새 배정 알림"
        className="fixed right-5 bottom-5 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-accent text-xl text-white shadow-pop transition-colors hover:bg-accent-strong"
      >
        🤖
        {advices.length > 0 && (
          <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-doing px-1 text-[11px] font-bold text-white ring-2 ring-surface">
            {advices.length}
          </span>
        )}
      </button>
      {open && (
        <div className="fixed right-5 bottom-20 z-40 flex w-[22.5rem] max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-ctl border border-line bg-surface shadow-pop">
          <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
            <span aria-hidden>🤖</span>
            <h3 className="text-sm font-bold">업무 비서</h3>
            <span className="text-[11px] text-ink-faint">TASK가 제때 끝나도록 챙겨 드립니다</span>
            <button className="btn-quiet ml-auto rounded-full px-1.5" aria-label="비서 닫기"
              onClick={() => setOpen(false)}>✕</button>
          </header>
          <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto p-3">
            {advices.length === 0 && (
              <p className="m-0 py-4 text-center text-xs text-ink-faint">
                ✓ 지금은 챙길 일이 없습니다. 새 배정·지연 위험·브리핑이 생기면 알려 드립니다.
              </p>
            )}
            {advices.map((a) => (
              <div key={a.key} className={`flex flex-col gap-1 rounded-ctl border p-2.5 ${KIND_TONE[a.kind]}`}>
                <div className="flex items-start gap-1.5">
                  <span aria-hidden className="shrink-0">{a.icon}</span>
                  <p className="m-0 min-w-0 flex-1 text-[13px] font-semibold">{a.title}</p>
                  <button
                    className="btn-quiet shrink-0 rounded px-1.5 text-[11px] text-ink-faint hover:text-ink"
                    aria-label={`확인: ${a.title}`}
                    onClick={() => dismiss(a)}
                  >확인</button>
                </div>
                {a.lines.map((line, i) => (
                  <p key={i} className="m-0 pl-6 text-xs leading-5 text-ink-soft">{line}</p>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
