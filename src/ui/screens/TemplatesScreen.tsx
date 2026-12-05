import { useState } from 'react'
import type { CycleType, TaskTemplate, TemplateChild, TemplateRevision } from '../../types'
import { CYCLE_TYPES } from '../../types'
import { partData, useAppStore } from '../../store/useAppStore'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { CYCLE_LABEL, fmtH } from '../format'
import { periodKeyLabel } from '../../domain/recurrence'

type RepeatCycle = Exclude<CycleType, 'SINGLE'>
const toLines = (items: { text: string }[]) => items.map((c) => c.text).join('\n')
const fromLines = (text: string) => text.split('\n').map((s) => s.trim()).filter(Boolean).map((text) => ({ text }))

function TemplateEditor({ tpl, onClose }: { tpl: TaskTemplate | null; onClose: () => void }) {
  const store = useAppStore()
  const { members, settings } = partData(store.data)
  const [title, setTitle] = useState(tpl?.title ?? '')
  const [cycleType, setCycleType] = useState<RepeatCycle>(tpl?.cycleType ?? 'WEEKLY')
  const [defaultAssigneeId, setDefaultAssigneeId] = useState(tpl?.defaultAssigneeId ?? '')
  const [estimatedHours, setEstimatedHours] = useState(tpl?.estimatedHours ?? 1)
  const [prerequisites, setPrerequisites] = useState(tpl?.prerequisites ?? '')
  const [checklistText, setChecklistText] = useState(toLines(tpl?.checklist ?? []))
  const [children, setChildren] = useState<TemplateChild[]>(tpl?.children ?? [])
  const [error, setError] = useState<string | null>(null)

  const cycles = CYCLE_TYPES.filter((c): c is RepeatCycle =>
    c !== 'SINGLE' && settings.enabledCycleTypes.includes(c))

  const setChild = (i: number, patch: Partial<TemplateChild>) =>
    setChildren(children.map((c, j) => (j === i ? { ...c, ...patch } : c)))

  const save = () => {
    if (!title.trim()) { setError('제목을 입력하세요.'); return }
    store.saveTemplate({
      id: tpl?.id,
      cycleType, title,
      prerequisites: prerequisites || undefined,
      estimatedHours,
      checklist: fromLines(checklistText),
      children,
      defaultAssigneeId: defaultAssigneeId || undefined,
      lastGeneratedPeriodKey: tpl?.lastGeneratedPeriodKey,
    })
    onClose()
  }

  return (
    <Modal title={tpl ? '템플릿 편집' : '새 템플릿'} onClose={onClose}>
      <div className="flex flex-col gap-3.5 text-sm">
        <label className="flex flex-col gap-1.5">
          <span className="field-label">제목</span>
          <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="field-label">주기</span>
            <select className="field" value={cycleType}
              onChange={(e) => setCycleType(e.target.value as RepeatCycle)}>
              {cycles.map((c) => <option key={c} value={c}>{CYCLE_LABEL[c]}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">기본 담당자</span>
            <select className="field" value={defaultAssigneeId}
              onChange={(e) => setDefaultAssigneeId(e.target.value)}>
              <option value="">미지정</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
        </div>
        {children.length === 0 && (
          <label className="flex flex-col gap-1.5">
            <span className="field-label">예상 공수 (h)</span>
            <input type="number" step={settings.hourUnit} min={settings.hourUnit}
              className="field" value={estimatedHours}
              onChange={(e) => setEstimatedHours(Number(e.target.value))} />
          </label>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="field-label">필요 사항</span>
          <textarea className="field" rows={2} value={prerequisites}
            onChange={(e) => setPrerequisites(e.target.value)} />
        </label>
        {children.length === 0 && (
          <label className="flex flex-col gap-1.5">
            <span className="field-label">완료 조건 체크리스트 (한 줄에 하나)</span>
            <textarea className="field" rows={3} value={checklistText}
              onChange={(e) => setChecklistText(e.target.value)} />
          </label>
        )}
        <div className="flex flex-col gap-2 rounded-ctl border border-line bg-sunken/60 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-ink-soft">하위 템플릿 ({children.length})</span>
            <button className="btn btn-ghost px-2 py-0.5 text-xs"
              onClick={() => setChildren([...children, { title: '', estimatedHours: 1, checklist: [] }])}>
              + 하위 추가
            </button>
          </div>
          {children.map((c, i) => (
            <div key={i} className="flex flex-col gap-1.5 rounded-ctl border border-line bg-surface p-2.5">
              <div className="flex gap-2">
                <input className="field flex-1" placeholder="하위 제목"
                  value={c.title} onChange={(e) => setChild(i, { title: e.target.value })} />
                <input type="number" step={settings.hourUnit} min={settings.hourUnit}
                  className="field w-20" value={c.estimatedHours}
                  onChange={(e) => setChild(i, { estimatedHours: Number(e.target.value) })} />
                <button className="btn-quiet rounded px-1.5 text-xs hover:text-risk-text"
                  onClick={() => setChildren(children.filter((_, j) => j !== i))}>삭제</button>
              </div>
              <textarea className="field text-xs" rows={2}
                placeholder="하위 체크리스트 (한 줄에 하나)"
                value={toLines(c.checklist)}
                onChange={(e) => setChild(i, { checklist: fromLines(e.target.value) })} />
            </div>
          ))}
          {children.length > 0 && (
            <p className="text-xs text-ink-faint">
              하위가 있으면 상위 공수는 하위 합계({fmtH(children.reduce((s, c) => s + c.estimatedHours, 0))})로 자동 계산됩니다.
            </p>
          )}
        </div>
        {error && <p className="font-medium text-risk-text">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <button className="btn btn-ghost" onClick={onClose}>취소</button>
          <button className="btn btn-primary" onClick={save}>저장</button>
        </div>
      </div>
    </Modal>
  )
}


const ACTION_LABEL: Record<TemplateRevision['action'], string> = {
  CREATED: '생성',
  EDITED: '편집',
  REFINED_FROM_TASK: 'TASK 완료 반영',
  IMPORTED_FROM_TASK: 'TASK에서 등록',
}

/** '3일 전' 같은 상대 표기 — 정확한 일시는 이력 목록에서 본다 */
function relTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const min = Math.floor(diff / 60000)
  if (min < 1) return '방금'
  if (min < 60) return `${min}분 전`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}시간 전`
  const day = Math.floor(hr / 24)
  if (day < 30) return `${day}일 전`
  return new Date(iso).toLocaleDateString('ko-KR')
}

function HistoryDialog({ tpl, onClose }: { tpl: TaskTemplate; onClose: () => void }) {
  return (
    <Modal title={`${tpl.title} — 변경 이력`} onClose={onClose}>
      <div className="flex flex-col gap-2.5 text-sm">
        <p className="m-0 text-xs text-ink-faint">
          현재 v{tpl.version} · 최근 {tpl.history.length}건을 보관합니다.
        </p>
        {tpl.history.map((h) => (
          <div key={`${h.version}-${h.at}`} className="flex flex-col gap-1 rounded-ctl border border-line bg-sunken/50 p-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="rounded bg-accent-soft px-1.5 py-px font-semibold text-accent">v{h.version}</span>
              <span className="font-semibold">{ACTION_LABEL[h.action]}</span>
              <span className="text-ink-soft">{h.byName}</span>
              <span className="ml-auto text-ink-faint" title={h.at}>
                {new Date(h.at).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })}
              </span>
            </div>
            <ul className="m-0 flex list-disc flex-col gap-0.5 pl-4 text-xs text-ink-soft">
              {h.changes.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          </div>
        ))}
        <div className="flex justify-end border-t border-line pt-3">
          <button className="btn btn-ghost" onClick={onClose}>닫기</button>
        </div>
      </div>
    </Modal>
  )
}

export function TemplatesScreen() {
  const [historyOf, setHistoryOf] = useState<TaskTemplate | null>(null)
  const store = useAppStore()
  const { templates } = partData(store.data)
  const [editor, setEditor] = useState<{ tpl: TaskTemplate | null } | null>(null)


  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[15px] font-bold tracking-tight">업무 프로세스 템플릿</h2>
        <div className="ml-auto flex gap-2">
          <button className="btn btn-primary"
            onClick={() => setEditor({ tpl: null })}>+ 새 템플릿</button>
        </div>
      </div>
      {templates.length === 0 && (
        <p className="py-10 text-center text-sm text-ink-faint">
          템플릿이 없습니다. 완료한 업무를 템플릿으로 저장해 두면 새 TASK 등록 시 하위 구성까지 그대로 불러올 수 있습니다.
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {templates.map((t) => (
          <div key={t.id} className="ui-card flex flex-col gap-2.5 p-4 text-sm transition-shadow hover:shadow-raise">
            <div className="flex items-center gap-2">
              <Badge tone="blue">{CYCLE_LABEL[t.cycleType]}</Badge>
              <span className="truncate font-semibold">{t.title}</span>
              <span className="ml-auto shrink-0 text-xs font-medium text-ink-faint">{fmtH(t.estimatedHours)}</span>
            </div>
            <div className="text-xs text-ink-faint">
              <span className="mr-1.5 rounded bg-sunken px-1.5 py-px font-semibold text-ink-soft">v{t.version}</span>
              {t.children.length > 0
                ? `하위 ${t.children.length}개`
                : `체크리스트 ${t.checklist.length}개`}
              {t.lastGeneratedPeriodKey && ` · 마지막 생성: ${periodKeyLabel(t.lastGeneratedPeriodKey)}`}
            </div>
            {t.children.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-1 rounded-ctl border border-line bg-sunken/50 p-2">
                {t.children.map((c, i) => (
                  <li key={`${c.title}-${i}`} className="flex items-baseline gap-1.5 text-xs">
                    <span className="shrink-0 text-ink-faint">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate" title={c.title}>{c.title}</span>
                    {c.checklist.length > 0 && (
                      <span className="shrink-0 text-[10px] text-ink-faint">☑ {c.checklist.length}</span>
                    )}
                    <span className="shrink-0 font-medium text-ink-soft">{fmtH(c.estimatedHours)}</span>
                  </li>
                ))}
              </ul>
            )}
            {t.children.length === 0 && t.checklist.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-0.5 rounded-ctl border border-line bg-sunken/50 p-2 text-xs text-ink-soft">
                {t.checklist.map((c, i) => <li key={i} className="truncate" title={c.text}>☐ {c.text}</li>)}
              </ul>
            )}
            {t.history.length > 0 && (
              <button className="self-start text-[11px] font-medium text-accent underline-offset-2 hover:underline"
                onClick={() => setHistoryOf(t)}>
                변경 이력 {t.history.length}건 — 최근 {relTime(t.history[0].at)} · {t.history[0].byName}
              </button>
            )}
            <div className="mt-auto flex gap-1.5 border-t border-line pt-2.5">
              <button className="btn btn-primary px-2 py-0.5 text-xs"
                onClick={() => setEditor({ tpl: t })}>편집</button>
              <button className="btn btn-danger ml-auto px-2 py-0.5 text-xs"
                onClick={() => { if (window.confirm('템플릿을 삭제할까요? (이미 생성된 TASK는 유지됩니다)')) store.deleteTemplate(t.id) }}>삭제</button>
            </div>
          </div>
        ))}
      </div>
      {editor && <TemplateEditor tpl={editor.tpl} onClose={() => setEditor(null)} />}
      {historyOf && <HistoryDialog tpl={historyOf} onClose={() => setHistoryOf(null)} />}
    </div>
  )
}
