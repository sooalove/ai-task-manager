import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Markdown } from './Markdown'
import { MarkdownToolbar, type ToolbarCmd } from './MarkdownToolbar'
import {
  MARK, continueList, indentLines, insertDivider, insertLink,
  pasteOverSelection, toggleCheckboxAt, togglePrefix, toggleWrap,
  type Edit, type LineKind, type Sel,
} from './editing'

/**
 * 마크다운 입력 칸 — GitHub 코멘트 에디터식 작성 경험.
 * 서식 툴바 + 단축키(⌘B/I/E/K…) + Enter 목록 이어쓰기 + Tab 들여쓰기 + 미리보기 토글.
 * 한 화면에 여러 개 놓여도 구분되도록 토글 버튼의 접근성 이름은 `${name} 작성` 형태.
 */
export function MarkdownField({
  name, hint, value, onChange, initialPreview = false, rows = 12, placeholder,
  density = 'default', escapeAction = 'none',
}: {
  name: string
  hint?: string
  value: string
  onChange: (v: string) => void
  initialPreview?: boolean
  rows?: number
  placeholder?: string
  /** dense: 답글처럼 좁고 짧은 입력 — 툴바 축약 */
  density?: 'default' | 'dense'
  /** 'preview'면 Esc로 미리보기 복귀 (모달 안에서는 'none' — 모달 닫기 보존) */
  escapeAction?: 'none' | 'preview'
}) {
  const [view, setView] = useState<'write' | 'preview'>(initialPreview ? 'preview' : 'write')
  // 마우스로 조절한 입력창 높이 — null이면 rows 기본값. 미리보기를 오가도 유지된다
  const [height, setHeight] = useState<number | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)

  const MIN_HEIGHT = 96
  const startResize = (e: { clientY: number; preventDefault(): void }) => {
    e.preventDefault() // 드래그 중 텍스트 선택 방지
    const startY = e.clientY
    const startH = height ?? ref.current?.offsetHeight ?? 0
    // 상한: 뷰포트 60% — 모달·패널 안에서 머리글(닫기 버튼)이 밀려나지 않게
    const maxH = Math.round((typeof window !== 'undefined' ? window.innerHeight : 800) * 0.6)
    const onMove = (ev: PointerEvent) =>
      setHeight(Math.min(maxH, Math.max(MIN_HEIGHT, startH + ev.clientY - startY)))
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }
  // 편집 적용 후 복원할 선택 영역 — controlled textarea는 리렌더 시 캐럿이 끝으로 튄다
  const pending = useRef<Edit | null>(null)

  useLayoutEffect(() => {
    const p = pending.current
    const el = ref.current
    if (!p || !el) return
    pending.current = null
    // 저장이 거부돼 값이 되돌아오지 않았으면 캐럿을 강제 이동하지 않는다
    if (el.value === p.nextValue) el.setSelectionRange(p.nextSelStart, p.nextSelEnd)
  })

  const currentSel = (): Sel | null => {
    const el = ref.current
    if (!el) return null
    return { value: el.value, start: el.selectionStart, end: el.selectionEnd }
  }
  const apply = (edit: Edit) => {
    pending.current = edit
    onChange(edit.nextValue)
  }

  const exec = (cmd: ToolbarCmd) => {
    const sel = currentSel()
    if (!sel) return
    switch (cmd) {
      case 'bold': return apply(toggleWrap(sel, MARK.bold))
      case 'italic': return apply(toggleWrap(sel, MARK.italic))
      case 'strike': return apply(toggleWrap(sel, MARK.strike))
      case 'code': return apply(toggleWrap(sel, MARK.code))
      case 'link': return apply(insertLink(sel))
      case 'divider': return apply(insertDivider(sel))
      default: return apply(togglePrefix(sel, cmd as Exclude<LineKind, 'plain'>))
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // 한글(IME) 조합 중의 키는 글자 확정이다 — 어떤 편집에도 개입하지 않는다
    if (e.nativeEvent.isComposing || e.keyCode === 229) return

    if (e.key === 'Escape' && escapeAction === 'preview') {
      e.stopPropagation()
      setView('preview')
      return
    }

    const mod = e.metaKey || e.ctrlKey

    if (e.key === 'Enter') {
      if (mod || e.shiftKey) return // ⌘Enter = 저장(모달), Shift+Enter = 순수 줄바꿈
      const sel = currentSel()
      const edit = sel && continueList(sel)
      if (edit) { e.preventDefault(); apply(edit) }
      return
    }

    if (e.key === 'Tab' && !mod) {
      const sel = currentSel()
      const edit = sel && indentLines(sel, e.shiftKey ? -1 : 1)
      if (edit) { e.preventDefault(); apply(edit) } // 편집이 없으면 Tab은 포커스 이동
      return
    }

    if (!mod) return
    // ⌘/Ctrl+Alt+1·2·3 = 제목 레벨 (Notion 관례)
    if (e.altKey) {
      const h = ({ Digit1: 'h1', Digit2: 'h2', Digit3: 'h3' } as const)[e.code]
      if (h) { e.preventDefault(); exec(h as ToolbarCmd) }
      return
    }
    // e.code 기준 — Shift+7이 '&'가 되는 레이아웃 문제를 피한다
    const cmd: ToolbarCmd | undefined = e.shiftKey
      ? ({ Digit8: 'bullet', Digit7: 'ordered', KeyL: 'check', Period: 'quote', KeyX: 'strike' } as const)[e.code]
      : ({ KeyB: 'bold', KeyI: 'italic', KeyE: 'code', KeyK: 'link' } as const)[e.code]
    if (cmd) { e.preventDefault(); exec(cmd) }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="field-label">
          {name}
          {hint && <span className="font-normal text-ink-faint"> {hint}</span>}
          <span className="font-normal text-ink-faint"> · 마크다운 지원</span>
        </span>
        <div className="flex shrink-0 gap-0.5 rounded-full bg-sunken p-0.5 text-[11px]">
          {([['write', '작성'], ['preview', '미리보기']] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-label={`${name} ${label}`}
              onClick={() => setView(k)}
              className={`rounded-full px-2 py-0.5 transition-colors ${
                view === k ? 'bg-surface font-semibold shadow-card' : 'text-ink-soft hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {view === 'write' ? (
        <div className="flex flex-col overflow-hidden rounded-ctl border border-line-strong bg-surface transition-shadow focus-within:border-focus focus-within:ring-2 focus-within:ring-focus/15">
          <MarkdownToolbar name={name} density={density} onCmd={exec} />
          <textarea
            ref={ref}
            aria-label={name}
            className="w-full resize-none bg-surface px-3 py-2 text-sm outline-none font-[inherit]"
            style={height !== null ? { height: `${height}px` } : undefined}
            rows={rows}
            placeholder={placeholder}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={(e) => {
              const sel = currentSel()
              const edit = sel && pasteOverSelection(sel, e.clipboardData.getData('text/plain'))
              if (edit) { e.preventDefault(); apply(edit) } // 선택 위 URL = 링크
            }}
          />
          {/* 높이 조절 핸들 — 하단 바를 끌어 입력창을 원하는 크기로 */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label={`${name} 입력창 높이 조절`}
            title="끌어서 높이 조절"
            className="group flex h-3.5 shrink-0 cursor-row-resize items-center justify-center border-t border-line bg-sunken/60 touch-none"
            onPointerDown={startResize}
          >
            <span className="h-1 w-10 rounded-full bg-line-strong transition-colors group-hover:bg-ink-faint" />
          </div>
        </div>
      ) : (
        <div
          className="min-h-16 cursor-text rounded-ctl border border-line bg-surface px-3 py-2"
          title="클릭하면 바로 수정할 수 있습니다"
          onClick={(e) => {
            // 본문 클릭 = 바로 수정 (노션처럼). 링크·체크박스는 제 역할이 우선
            if ((e.target as HTMLElement).closest('a')) return
            setView('write')
          }}
        >
          {value.trim()
            ? (
              <Markdown
                text={value}
                onToggleCheckbox={(i) => onChange(toggleCheckboxAt(value, i))}
              />
            )
            : <p className="text-sm text-ink-faint">내용이 없습니다. 클릭해서 입력하세요.</p>}
        </div>
      )}
    </div>
  )
}
