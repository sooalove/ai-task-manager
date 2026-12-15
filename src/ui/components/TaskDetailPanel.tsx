import { useState } from 'react'
import type { ID, PartSettings } from '../../types'
import { effortOutlook } from '../../domain/effort'
import { fieldOptionLabel, headerFields } from '../../domain/customFields'
import type { TaskView } from '../../domain/progress'
import { dailyHoursForTask } from '../../domain/workload'
import { useAppStore } from '../../store/useAppStore'
import { Badge } from './Badge'
import { ProgressBar } from './ProgressBar'
import { MarkdownField } from '../markdown/MarkdownField'
import { fmtH, STATUS_LABEL } from '../format'

const round1 = (h: number) => Math.round(h * 10) / 10

/**
 * 실행 패널 — 모달 없이 보고(상세·필요사항) 기록한다(체크리스트·진행률·상태).
 * 계획값 변경(기간·담당·공수)과 구조 변경은 '편집'(모달) 담당.
 */
export function TaskDetailPanel({ view, todayISO, settings, onEdit, onComplete, onSelect }: {
  view: TaskView
  todayISO: string
  settings: PartSettings
  onEdit: () => void
  onComplete: () => void
  /** 상위 패널에서 하위를 고를 때 */
  onSelect?: (id: ID) => void
}) {
  const store = useAppStore()
  const t = view.task
  // 하위 TASK면 상위를 찾는다 — 상위 상세내용은 하위들이 공유하는 공통 문서다
  const parentTask = t.parentTaskId
    ? store.data.tasks.find((x) => x.id === t.parentTaskId)
    : undefined
  // 인라인 저장 결과 — 무음 실패를 없앤다 (성공 ✓ / 거부 사유)
  const [saveNote, setSaveNote] = useState<{ ok: boolean; msg?: string } | null>(null)
  const saveField = (patch: Parameters<typeof store.updateTask>[1]) => {
    const r = store.updateTask(t.id, patch)
    setSaveNote(r.ok ? { ok: true } : { ok: false, msg: r.error })
  }
  const saveParentField = (v: string) => {
    if (!parentTask) return
    const r = store.updateTask(parentTask.id, { description: v || undefined })
    setSaveNote(r.ok ? { ok: true } : { ok: false, msg: r.error })
  }
  const outlook = effortOutlook(view, todayISO, settings)
  const heads = headerFields(settings.customFields)
  const chips = heads
    .map((f) => fieldOptionLabel(settings.customFields, f.id, t.customFields?.[f.id]))
    .filter((l): l is string => Boolean(l))
  // 가동률과 같은 균등 분배 — 여러 날 TASK는 하루 분량을 함께 보여준다
  const daily = dailyHoursForTask(view, settings)
  const perDay = daily.dates.length >= 2 ? round1(daily.hoursPerDay) : null

  return (
    <section data-testid="task-detail-panel" className="flex min-w-0 flex-col rounded-ctl border border-line bg-surface">
      {/* ① 헤더 — 무엇을·어디까지 */}
      <header className="flex flex-col gap-1.5 border-b border-line px-4 py-3">
        {parentTask && (
          // 하위 TASK는 상위 맥락이 먼저 보여야 한다 — 클릭하면 상위로 이동
          <button
            aria-label={`상위 TASK로 이동: ${parentTask.title}`}
            className="flex min-w-0 items-center gap-1 self-start text-[11px] font-medium text-ink-faint underline-offset-2 hover:text-ink hover:underline"
            onClick={() => onSelect?.(parentTask.id)}
          >
            <span aria-hidden>↰</span>
            <span className="min-w-0 truncate">{parentTask.title}</span>
            <span aria-hidden>›</span>
          </button>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((l) => <Badge key={l} tone="blue">{l}</Badge>)}
          <h3 className={`min-w-0 flex-1 text-[15px] font-bold tracking-tight ${
            view.status === 'DONE' ? 'text-ink-faint line-through decoration-ink-faint/60' : ''
          }`}>{t.title}</h3>
        </div>
        <p className="m-0 text-xs text-ink-soft">
          {view.startDate} ~ {view.endDate} · {STATUS_LABEL[view.status]} · 예상 {fmtH(view.estimatedHours)}
          {perDay !== null && <> (일 {fmtH(perDay)})</>}
          {t.actualHours !== undefined && <> · 실제 {fmtH(t.actualHours)}</>}
        </p>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1"><ProgressBar value={view.progress} /></div>
          <span className="shrink-0 text-xs font-semibold">{view.progress}%</span>
        </div>
        {view.status !== 'DONE' && outlook.severity !== 'OK' && (
          <p className="m-0 text-xs font-semibold text-risk-text">
            {outlook.severity === 'IMPOSSIBLE' ? '⏱ 남은 공수를 기한 내에 소화하기 어렵습니다' : `⏱ 기한 내 완료하려면 일 ${fmtH(outlook.requiredPerDay)} 필요`}
          </p>
        )}
      </header>

      <div className="flex min-w-0 flex-col gap-4 px-4 py-3.5">
        {/* ② 공통 상세 — 하위 TASK에서도 상위의 상세내용을 함께 보고 고친다 (파트 공통 문서) */}
        {parentTask && (
          <MarkdownField
            key={`shared-${parentTask.id}`}
            name="공통 상세"
            hint={`(상위: ${parentTask.title})`}
            value={parentTask.description ?? ''}
            onChange={(v) => saveParentField(v)}
            initialPreview={Boolean(parentTask.description?.trim())}
            escapeAction="preview"
            rows={6}
            placeholder="상위 TASK의 공통 설명 — 하위 어디서든 함께 수정됩니다"
          />
        )}

        {/* ③ 상세 내용 — 마크다운 본문. 팝업 없이 바로 수정 (입력 즉시 저장) */}
        <MarkdownField
          key={`desc-${t.id}`}
          name="상세 내용"
          value={t.description ?? ''}
          onChange={(v) => saveField({ description: v || undefined })}
          initialPreview={Boolean(t.description?.trim())}
          escapeAction="preview"
          placeholder={'마크다운 지원 — # 제목, - 목록, - [ ] 체크, **굵게**'}
        />
        {saveNote && (saveNote.ok
          ? <p role="status" className="m-0 text-[11px] font-medium text-load-ok-text">✓ 저장됨</p>
          : <p role="alert" className="m-0 text-[11px] font-medium text-risk-text">⚠ 저장되지 않았습니다 — {saveNote.msg}</p>)}

        {/* ④ 체크리스트 — 실행의 본체. 없으면 수동 진행률 */}
        {!view.isParent && (
          t.checklist.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <p className="m-0 text-xs font-semibold text-ink-soft">
                체크리스트 {t.checklist.filter((c) => c.done).length}/{t.checklist.length}
              </p>
              {t.checklist.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" checked={c.done} onChange={() => store.toggleChecklistItem(t.id, c.id)} />
                  <span className={c.done ? 'text-ink-faint line-through' : ''}>{c.text}</span>
                </label>
              ))}
            </div>
          ) : (
            view.status !== 'DONE' && (
              <label className="flex items-center gap-2 text-xs text-ink-soft">
                진행률 직접 입력
                <input type="number" min={0} max={100} className="field w-20 px-2 py-0.5"
                  value={view.progress}
                  onChange={(e) => store.setProgress(t.id, Number(e.target.value))} />
                %
                {view.status === 'TODO' && (
                  <button className="btn btn-ghost px-2 py-0.5 text-xs"
                    onClick={() => store.setStatus(t.id, 'IN_PROGRESS')}>시작</button>
                )}
              </label>
            )
          )
        )}

        {/* ⑤ 하위 TASK — 상위 선택 시 */}
        {view.isParent && (
          <div className="flex flex-col gap-1.5">
            <p className="m-0 text-xs font-semibold text-ink-soft">하위 TASK {view.children.length}건</p>
            {view.children.map((c) => (
              <button key={c.task.id}
                className="flex items-center gap-2 rounded-ctl px-2 py-1.5 text-left text-sm transition-colors hover:bg-sunken"
                onClick={() => onSelect?.(c.task.id)}>
                <span className={`min-w-0 flex-1 truncate ${c.status === 'DONE' ? 'text-ink-faint line-through' : ''}`}>{c.task.title}</span>
                <span className="w-20 shrink-0"><ProgressBar value={c.progress} /></span>
                <span className="shrink-0 text-[11px] text-ink-faint">{fmtH(c.estimatedHours)}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ⑥ 액션 — 완료는 패널이 독점 (리스트 오클릭 방지) */}
      <footer className="flex items-center gap-2 border-t border-line px-4 py-2.5">
        {!view.isParent && view.status !== 'DONE' && (
          <button className="btn btn-success px-3 py-1 text-xs" onClick={onComplete}>완료 처리</button>
        )}
        {!view.isParent && view.status === 'DONE' && (
          <button className="btn btn-ghost px-3 py-1 text-xs"
            onClick={() => store.setStatus(t.id, 'IN_PROGRESS')}>완료 취소</button>
        )}
        <button className="btn btn-ghost ml-auto px-3 py-1 text-xs" onClick={onEdit}>편집</button>
      </footer>
    </section>
  )
}
