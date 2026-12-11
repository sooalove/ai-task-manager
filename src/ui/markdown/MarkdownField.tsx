import { useState } from 'react'
import { Markdown } from './Markdown'

/**
 * 마크다운 입력 칸 — 작성/미리보기 토글 (노션처럼 읽기 우선이면 initialPreview).
 * 한 화면에 여러 개 놓여도 구분되도록 토글 버튼의 접근성 이름은 `${name} 작성` 형태.
 */
export function MarkdownField({ name, hint, value, onChange, initialPreview = false, rows = 12, placeholder }: {
  name: string
  hint?: string
  value: string
  onChange: (v: string) => void
  initialPreview?: boolean
  rows?: number
  placeholder?: string
}) {
  const [view, setView] = useState<'write' | 'preview'>(initialPreview ? 'preview' : 'write')
  return (
    <div className="flex flex-col gap-1.5">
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
        <textarea
          aria-label={name}
          className="field font-[inherit]"
          rows={rows}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <div
          className="min-h-16 cursor-text rounded-ctl border border-line bg-surface px-3 py-2"
          title="클릭하면 바로 수정할 수 있습니다"
          onClick={(e) => {
            // 본문 클릭 = 바로 수정 (노션처럼). 링크 클릭은 링크가 우선
            if ((e.target as HTMLElement).closest('a')) return
            setView('write')
          }}
        >
          {value.trim()
            ? <Markdown text={value} />
            : <p className="text-sm text-ink-faint">내용이 없습니다. 클릭해서 입력하세요.</p>}
        </div>
      )}
    </div>
  )
}
