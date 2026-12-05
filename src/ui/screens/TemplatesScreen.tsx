import { useState } from 'react'
import type { CycleType, TaskTemplate, TemplateChild } from '../../types'
import { CYCLE_TYPES } from '../../types'
import { partData, useAppStore, type GenResult } from '../../store/useAppStore'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { CYCLE_LABEL, fmtH, todayISO } from '../format'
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

export function TemplatesScreen() {
  const store = useAppStore()
  const { templates } = partData(store.data)
  const [editor, setEditor] = useState<{ tpl: TaskTemplate | null } | null>(null)
  const [results, setResults] = useState<GenResult[] | null>(null)

  const generate = (ids: string[]) => setResults(store.generateNextPeriods(ids, todayISO()))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[15px] font-bold tracking-tight">반복 업무 템플릿</h2>
        <div className="ml-auto flex gap-2">
          <button className="btn btn-ghost"
            onClick={() => generate(templates.map((t) => t.id))}
            disabled={templates.length === 0}>전체 다음 주기 생성</button>
          <button className="btn btn-primary"
            onClick={() => setEditor({ tpl: null })}>+ 새 템플릿</button>
        </div>
      </div>
      {results && (
        <div className="animate-pop-in rounded-ctl border border-doing/25 bg-doing-soft p-3 text-sm text-doing-text">
          {results.map((r, i) => (
            <div key={i}>
              {r.title}: {r.result === 'CREATED' ? '✅ 생성됨' : r.result === 'DUPLICATE' ? '⏭️ 이미 생성됨 (같은 기간)' : '건너뜀'}
            </div>
          ))}
          <button className="mt-1.5 text-xs font-medium underline underline-offset-2" onClick={() => setResults(null)}>닫기</button>
        </div>
      )}
      {templates.length === 0 && (
        <p className="py-10 text-center text-sm text-ink-faint">
          템플릿이 없습니다. 반복 업무(주별·월별 등)를 템플릿으로 만들어 두면 매 주기 자동 복제됩니다.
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
              하위 {t.children.length}개 · 체크리스트 {t.checklist.length}개
              {t.lastGeneratedPeriodKey && ` · 마지막 생성: ${periodKeyLabel(t.lastGeneratedPeriodKey)}`}
            </div>
            <div className="mt-auto flex gap-1.5 border-t border-line pt-2.5">
              <button className="btn btn-primary px-2 py-0.5 text-xs"
                onClick={() => generate([t.id])}>다음 주기 생성</button>
              <button className="btn btn-ghost px-2 py-0.5 text-xs"
                onClick={() => setEditor({ tpl: t })}>편집</button>
              <button className="btn btn-danger ml-auto px-2 py-0.5 text-xs"
                onClick={() => { if (window.confirm('템플릿을 삭제할까요? (이미 생성된 TASK는 유지됩니다)')) store.deleteTemplate(t.id) }}>삭제</button>
            </div>
          </div>
        ))}
      </div>
      {editor && <TemplateEditor tpl={editor.tpl} onClose={() => setEditor(null)} />}
    </div>
  )
}
