/** GitHub 코멘트 에디터식 서식 툴바 — 글리프는 전부 텍스트/유니코드 (외부 아이콘 없음) */

export type ToolbarCmd =
  | 'h2' | 'bold' | 'italic' | 'strike' | 'code' | 'link'
  | 'quote' | 'bullet' | 'ordered' | 'check' | 'divider'

type Item = { cmd: ToolbarCmd; glyph: string; label: string; glyphClass?: string }
type Group = Item[]

const GROUPS: Group[] = [
  // 라벨은 '머리글' — TASK의 '제목' 입력칸과 접근성 이름이 겹치지 않게
  [{ cmd: 'h2', glyph: 'H', label: '머리글 (⌘/Ctrl+Alt+2)' }],
  [
    { cmd: 'bold', glyph: 'B', label: '굵게 (⌘/Ctrl+B)', glyphClass: 'font-bold' },
    { cmd: 'italic', glyph: 'I', label: '기울임 (⌘/Ctrl+I)', glyphClass: 'italic' },
    { cmd: 'strike', glyph: 'S', label: '취소선 (⌘/Ctrl+Shift+X)', glyphClass: 'line-through' },
    { cmd: 'code', glyph: '‹›', label: '코드 (⌘/Ctrl+E) — 여러 줄 선택 시 코드블록' },
  ],
  [{ cmd: 'link', glyph: '↗', label: '링크 (⌘/Ctrl+K) — http(s)://로 시작해야 링크로 보입니다' }],
  [
    { cmd: 'quote', glyph: '❝', label: '인용 (⌘/Ctrl+Shift+.)' },
    { cmd: 'bullet', glyph: '•', label: '불릿 목록 (⌘/Ctrl+Shift+8)' },
    { cmd: 'ordered', glyph: '1.', label: '번호 목록 (⌘/Ctrl+Shift+7)' },
    { cmd: 'check', glyph: '☑', label: '체크 목록 (⌘/Ctrl+Shift+L)' },
  ],
  [{ cmd: 'divider', glyph: '—', label: '구분선' }],
]

// dense(답글 등 좁은 입력): 제목·인용·구분선 제거 — B I S ‹› ↗ • 1. ☑ 8개
const DENSE_HIDE: ToolbarCmd[] = ['h2', 'quote', 'divider']

export function MarkdownToolbar({ name, density = 'default', onCmd }: {
  name: string
  density?: 'default' | 'dense'
  onCmd: (cmd: ToolbarCmd) => void
}) {
  const dense = density === 'dense'
  const groups = GROUPS
    .map((g) => g.filter((it) => !dense || !DENSE_HIDE.includes(it.cmd)))
    .filter((g) => g.length > 0)
  let btnIndex = -1
  return (
    <div
      role="toolbar"
      aria-label={`${name} 서식`}
      className="flex flex-wrap items-center gap-0.5 rounded-t-ctl border-b border-line bg-sunken/70 px-1.5 py-1"
      onKeyDown={(e) => {
        // 로빙 포커스 — 화살표로 버튼 사이 이동 (탭 정지점은 1개)
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return
        const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'))
        const cur = buttons.indexOf(document.activeElement as HTMLButtonElement)
        if (cur === -1) return
        e.preventDefault()
        const next =
          e.key === 'Home' ? 0
          : e.key === 'End' ? buttons.length - 1
          : (cur + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
        buttons[next].focus()
      }}
    >
      {groups.map((g, gi) => (
        <span key={gi} className="flex items-center gap-0.5">
          {gi > 0 && !dense && <span aria-hidden className="mx-1 h-4 w-px bg-line" />}
          {g.map((it) => {
            btnIndex += 1
            return (
              <button
                key={it.cmd}
                type="button"
                tabIndex={btnIndex === 0 ? 0 : -1}
                aria-label={it.label}
                title={it.label}
                // mousedown preventDefault — 클릭해도 textarea 포커스·선택이 풀리지 않게
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onCmd(it.cmd)}
                className={`btn-quiet ${dense ? 'h-6' : 'h-7'} min-w-7 rounded px-1.5 text-[12px] text-ink-soft hover:text-ink ${it.glyphClass ?? ''}`}
              >
                {it.glyph}
              </button>
            )
          })}
        </span>
      ))}
    </div>
  )
}
