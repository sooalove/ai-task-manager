import { Fragment, type ReactNode } from 'react'

/**
 * 노션 본문 수준의 마크다운 서브셋 렌더러.
 * React 요소를 직접 만들고 innerHTML을 쓰지 않으므로 입력에 HTML이 섞여도 그대로 텍스트가 된다.
 * 지원: #/##/### 제목, 불릿·번호·체크박스 목록, > 인용, ``` 코드블록, --- 구분선,
 *       **굵게** *기울임* ~~취소선~~ `코드` [텍스트](http(s) 링크), 문단 내 줄바꿈.
 */

// 인라인 토큰 — 긴 구분자(**, ~~)를 짧은 것(*)보다 먼저 시도한다
const INLINE =
  /(`[^`]+`)|(\*\*[^*]+?\*\*)|(~~[^~]+?~~)|(\*[^*\s][^*]*?\*)|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g

function renderInline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let k = 0
  for (const m of text.matchAll(INLINE)) {
    const i = m.index ?? 0
    if (i > last) out.push(text.slice(last, i))
    const [whole, code, bold, strike, em, linkText, linkUrl] = m
    if (code) {
      out.push(
        <code key={k++} className="rounded bg-sunken px-1 text-[0.92em] ring-1 ring-line ring-inset">
          {code.slice(1, -1)}
        </code>,
      )
    } else if (bold) {
      out.push(<strong key={k++}>{bold.slice(2, -2)}</strong>)
    } else if (strike) {
      out.push(<del key={k++}>{strike.slice(2, -2)}</del>)
    } else if (em) {
      out.push(<em key={k++}>{em.slice(1, -1)}</em>)
    } else if (linkText && linkUrl) {
      out.push(
        <a
          key={k++}
          href={linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-focus underline underline-offset-2"
        >
          {linkText}
        </a>,
      )
    }
    last = i + whole.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** 문단·인용 내부의 연속 줄 — 줄 사이를 <br>로 잇는다 */
function joinLines(lines: string[]): ReactNode[] {
  const out: ReactNode[] = []
  lines.forEach((l, idx) => {
    if (idx > 0) out.push(<br key={`b${idx}`} />)
    out.push(<Fragment key={idx}>{renderInline(l)}</Fragment>)
  })
  return out
}

const CODE_FENCE = /^```/
const HEADING = /^(#{1,3})\s+(.*)$/
const DIVIDER = /^(-{3,}|\*{3,})$/
const QUOTE = /^>\s?/
const CHECK = /^(\s*)[-*]\s+\[( |x|X)\]\s+(.*)$/
const BULLET = /^(\s*)[-*]\s+(.*)$/
const ORDERED = /^\d+[.)]\s+(.*)$/

const isBlockStart = (line: string) =>
  CODE_FENCE.test(line) || HEADING.test(line) || DIVIDER.test(line.trim()) ||
  QUOTE.test(line) || CHECK.test(line) || BULLET.test(line) || ORDERED.test(line)

function parseBlocks(text: string, onToggleCheckbox?: (index: number) => void): ReactNode[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const out: ReactNode[] = []
  let i = 0
  let key = 0
  let checkIndex = 0 // 문서 전체 체크박스 순번 — toggleCheckboxAt과 같은 셈법

  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '') { i++; continue }

    if (CODE_FENCE.test(line)) {
      const buf: string[] = []
      i++
      while (i < lines.length && !CODE_FENCE.test(lines[i])) { buf.push(lines[i]); i++ }
      i++ // 닫는 ```
      out.push(
        <pre key={key++} className="overflow-x-auto rounded-ctl bg-sunken px-3 py-2 text-xs leading-relaxed">
          <code>{buf.join('\n')}</code>
        </pre>,
      )
      continue
    }

    const h = HEADING.exec(line)
    if (h) {
      const level = h[1].length
      const Tag = (['h1', 'h2', 'h3'] as const)[level - 1]
      const cls = ['mt-1 text-base font-bold', 'mt-1 text-[15px] font-bold', 'mt-0.5 text-sm font-bold'][level - 1]
      out.push(<Tag key={key++} className={cls}>{renderInline(h[2])}</Tag>)
      i++
      continue
    }

    if (DIVIDER.test(line.trim())) {
      out.push(<hr key={key++} className="my-1 border-line" />)
      i++
      continue
    }

    if (QUOTE.test(line)) {
      const buf: string[] = []
      while (i < lines.length && QUOTE.test(lines[i])) { buf.push(lines[i].replace(QUOTE, '')); i++ }
      out.push(
        <blockquote key={key++} className="border-l-2 border-line-strong pl-3 text-ink-soft">
          {joinLines(buf)}
        </blockquote>,
      )
      continue
    }

    if (CHECK.test(line)) {
      const items: { done: boolean; body: string; index: number }[] = []
      while (i < lines.length && CHECK.test(lines[i])) {
        const m = CHECK.exec(lines[i])!
        items.push({ done: m[2].toLowerCase() === 'x', body: m[3], index: checkIndex++ })
        i++
      }
      out.push(
        <ul key={key++} className="flex flex-col gap-0.5">
          {items.map((it, j) => (
            <li key={j}>
              {onToggleCheckbox ? (
                // GitHub 태스크 리스트처럼 미리보기에서 바로 체크 — 원문의 [ ]/[x]를 되쓴다
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={it.done}
                  aria-label={it.body}
                  className="btn-quiet mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded align-middle"
                  onClick={(e) => { e.stopPropagation(); onToggleCheckbox(it.index) }}
                >{it.done ? '☑' : '☐'}</button>
              ) : (
                <span aria-hidden className="mr-1.5">{it.done ? '☑' : '☐'}</span>
              )}
              {it.done
                ? <span className="text-ink-faint line-through">{renderInline(it.body)}</span>
                : renderInline(it.body)}
            </li>
          ))}
        </ul>,
      )
      continue
    }

    if (BULLET.test(line)) {
      // 들여쓴 불릿(공백 2칸 이상)은 직전 항목의 중첩 목록이 된다
      const items: Array<{ depth: 0 | 1; text: string }> = []
      while (i < lines.length && BULLET.test(lines[i]) && !CHECK.test(lines[i])) {
        const m = BULLET.exec(lines[i])!
        items.push({ depth: m[1].length >= 2 ? 1 : 0, text: m[2] })
        i++
      }
      const top: Array<{ text: string; children: string[] }> = []
      for (const it of items) {
        if (it.depth > 0 && top.length > 0) top[top.length - 1].children.push(it.text)
        else top.push({ text: it.text, children: [] })
      }
      out.push(
        <ul key={key++} className="flex list-disc flex-col gap-0.5 pl-5">
          {top.map((t, j) => (
            <li key={j}>
              {renderInline(t.text)}
              {t.children.length > 0 && (
                <ul className="mt-0.5 flex list-[circle] flex-col gap-0.5 pl-5">
                  {t.children.map((c, k) => <li key={k}>{renderInline(c)}</li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>,
      )
      continue
    }

    if (ORDERED.test(line)) {
      const items: string[] = []
      while (i < lines.length && ORDERED.test(lines[i])) {
        items.push(ORDERED.exec(lines[i])![1])
        i++
      }
      out.push(
        <ol key={key++} className="flex list-decimal flex-col gap-0.5 pl-5">
          {items.map((t, j) => <li key={j}>{renderInline(t)}</li>)}
        </ol>,
      )
      continue
    }

    // 문단 — 빈 줄이나 특수 블록 시작 전까지, 줄 사이는 <br>
    const buf: string[] = []
    while (i < lines.length && lines[i].trim() !== '' && !isBlockStart(lines[i])) {
      buf.push(lines[i])
      i++
    }
    out.push(<p key={key++}>{joinLines(buf)}</p>)
  }
  return out
}

export function Markdown({ text, className = '', onToggleCheckbox }: {
  text: string
  className?: string
  /** 미리보기에서 n번째 체크박스를 눌렀을 때 — 원문을 되쓰는 쪽(MarkdownField)이 처리 */
  onToggleCheckbox?: (index: number) => void
}) {
  const blocks = parseBlocks(text, onToggleCheckbox)
  if (blocks.length === 0) return null
  return (
    <div className={`flex flex-col gap-1.5 text-sm leading-relaxed break-words ${className}`}>
      {blocks}
    </div>
  )
}
