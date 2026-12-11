import type { ID, PartSettings } from '../../types'
import { toDate, workingDaysInRange } from '../../domain/dates'
import { effortOutlook } from '../../domain/effort'
import { fieldOptionLabel, headerFields } from '../../domain/customFields'
import type { TaskView } from '../../domain/progress'
import { useAppStore } from '../../store/useAppStore'
import { Badge } from './Badge'
import { ProgressBar } from './ProgressBar'
import { Markdown } from '../markdown/Markdown'
import { fmtH, STATUS_LABEL } from '../format'
import { WEEKDAY_SHORT } from '../usePeriod'

const withDow = (iso: string) => `${iso} (${WEEKDAY_SHORT[toDate(iso).getDay()]})`
const sum = (wl?: Record<string, number>) =>
  Math.round(Object.values(wl ?? {}).reduce((s, h) => s + h, 0) * 100) / 100

/**
 * 실행 패널 — 모달 없이 보고(상세·필요사항) 기록한다(체크리스트·진행률·수행시간).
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
  const unit = settings.hourUnit
  const logged = sum(t.workLog)

  // 기록 대상 날짜: 기간 안이면 오늘, 지난 TASK는 마감일, 미래 TASK는 시작일
  const targetDate =
    view.startDate <= todayISO && todayISO <= view.endDate ? todayISO
    : view.endDate < todayISO ? view.endDate
    : view.startDate
  const current = t.workLog?.[targetDate] ?? 0
  const record = (hours: number) => store.setWorkHours(t.id, targetDate, Math.max(0, Math.round(hours * 100) / 100))

  const workDays = workingDaysInRange(view.startDate, view.endDate, settings)
  const showGrid = !view.isParent &&
    (workDays.length >= 2 || Object.keys(t.workLog ?? {}).some((d) => d !== targetDate))
  const outlook = effortOutlook(view, todayISO, settings)
  const heads = headerFields(settings.customFields)
  const chips = heads
    .map((f) => fieldOptionLabel(settings.customFields, f.id, t.customFields?.[f.id]))
    .filter((l): l is string => Boolean(l))

  return (
    <section data-testid="task-detail-panel" className="flex min-w-0 flex-col rounded-ctl border border-line bg-surface">
      {/* ① 헤더 — 무엇을·어디까지 */}
      <header className="flex flex-col gap-1.5 border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((l) => <Badge key={l} tone="blue">{l}</Badge>)}
          <h3 className={`min-w-0 flex-1 text-[15px] font-bold tracking-tight ${
            view.status === 'DONE' ? 'text-ink-faint line-through decoration-ink-faint/60' : ''
          }`}>{t.title}</h3>
        </div>
        <p className="m-0 text-xs text-ink-soft">
          {view.startDate} ~ {view.endDate} · {STATUS_LABEL[view.status]} · 예상 {fmtH(view.estimatedHours)}
          {logged > 0 && <> · 기록 {fmtH(logged)}</>}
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
        {/* ② 오늘(대상일) 기록 — 하루의 유일한 필수 입력 */}
        {!view.isParent && (
          <div className="flex flex-col gap-2 rounded-ctl bg-sunken px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-ink-soft">
                수행시간 — {targetDate === todayISO ? `오늘 ${withDow(targetDate)}` : withDow(targetDate)}
              </span>
              <span className="ml-auto text-[11px] text-ink-faint">누적 {fmtH(logged)} / 예상 {fmtH(view.estimatedHours)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[0.5, 1, 2, 4].map((n) => (
                <button key={n} className="rounded-full border border-line bg-surface px-2 py-0.5 text-xs font-semibold text-ink-soft transition-colors hover:border-accent hover:text-accent"
                  onClick={() => record(current + n)}>+{n}</button>
              ))}
              <span className="mx-1 h-4 w-px bg-line" aria-hidden />
              <button aria-label="수행시간 감소" className="btn btn-ghost px-2 py-0.5 text-xs" onClick={() => record(current - unit)}>−</button>
              <input
                aria-label="오늘 수행시간" type="number" min={0} step={unit}
                className="field w-16 px-2 py-0.5 text-center text-sm"
                value={current}
                onChange={(e) => record(Number(e.target.value))}
              />
              <button aria-label="수행시간 증가" className="btn btn-ghost px-2 py-0.5 text-xs" onClick={() => record(current + unit)}>＋</button>
              {current > settings.standardDailyHours && (
                <span className="text-[11px] font-semibold text-notice-text">⚠ 하루 표준 {fmtH(settings.standardDailyHours)} 초과</span>
              )}
            </div>
          </div>
        )}

        {/* ③ 필요 사항 — 착수 전 확인 */}
        {t.prerequisites?.trim() && (
          <div className="flex flex-col gap-1">
            <p className="m-0 text-xs font-semibold text-ink-soft">필요 사항</p>
            <Markdown text={t.prerequisites} />
          </div>
        )}

        {/* ④ 완료 조건 체크리스트 — 실행의 본체. 없으면 수동 진행률 */}
        {!view.isParent && (
          t.checklist.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <p className="m-0 text-xs font-semibold text-ink-soft">
                완료 조건 {t.checklist.filter((c) => c.done).length}/{t.checklist.length}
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

        {/* ⑤ 상세 내용 — 마크다운 본문 */}
        {t.description?.trim() && (
          <div className="flex flex-col gap-1">
            <p className="m-0 text-xs font-semibold text-ink-soft">상세 내용</p>
            <Markdown text={t.description} />
          </div>
        )}

        {/* ⑥ 일자별 기록 — 여러 날에 걸친 TASK의 하루 단위 실적 */}
        {showGrid && (
          <div data-testid="worklog-grid" className="flex flex-col gap-1">
            <p className="m-0 text-xs font-semibold text-ink-soft">일자별 기록 <span className="font-normal text-ink-faint">(영업일)</span></p>
            <div className="overflow-x-auto">
              <div className="flex gap-1">
                {workDays.map((d) => (
                  <label key={d} className={`flex w-16 shrink-0 flex-col items-center gap-0.5 rounded-ctl border px-1 py-1.5 ${
                    d === todayISO ? 'border-doing/40 bg-doing/[0.04]' : 'border-line'
                  }`}>
                    <span className={`text-[10px] font-medium ${d === todayISO ? 'font-bold text-doing' : 'text-ink-faint'}`}>
                      {d.slice(5)}
                    </span>
                    <input
                      aria-label={`${d} 수행시간`}
                      type="number" min={0} step={unit}
                      className="field w-full px-1 py-0.5 text-center text-xs"
                      value={t.workLog?.[d] ?? ''}
                      placeholder="·"
                      onChange={(e) => store.setWorkHours(t.id, d, Math.max(0, Number(e.target.value || 0)))}
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ⑦ 하위 TASK — 상위 선택 시 */}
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

      {/* ⑧ 액션 — 완료는 패널이 독점 (리스트 오클릭 방지) */}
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
