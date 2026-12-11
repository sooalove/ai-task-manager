/**
 * 마크다운 작성 편집 유틸 — 전부 순수 함수 (React·DOM 무지).
 * textarea의 (value, selectionStart, selectionEnd)를 받아 다음 상태를 돌려준다.
 * null = 개입하지 않음: 호출부는 preventDefault 없이 브라우저 기본 동작에 맡긴다
 * (기본 Enter, Tab 포커스 이동, 네이티브 undo 스택이 살아 있어야 한다).
 *
 * 줄 해석 정규식은 렌더러(Markdown.tsx)와 반드시 동일해야 한다 —
 * 어긋나면 "입력은 됐는데 미리보기에 안 보임" 버그가 된다.
 */

export type Sel = { value: string; start: number; end: number }
export type Edit = { nextValue: string; nextSelStart: number; nextSelEnd: number }
export type MaybeEdit = Edit | null

// ── 줄 해석 (Markdown.tsx의 HEADING/QUOTE/CHECK/BULLET/ORDERED와 동일) ──────
export type LineKind = 'plain' | 'h1' | 'h2' | 'h3' | 'quote' | 'bullet' | 'check' | 'ordered'
export type ParsedLine = {
  indent: string
  kind: LineKind
  bulletChar: '-' | '*'
  ordinal: number
  delim: '.' | ')'
  checked: boolean
  body: string
  markerLen: number
}

const RE_HEADING = /^(#{1,3})\s+(.*)$/
const RE_QUOTE = /^>\s?(.*)$/
const RE_CHECK = /^(\s*)([-*])\s+\[( |x|X)\]\s+(.*)$/
const RE_BULLET = /^(\s*)([-*])\s+(.*)$/
const RE_ORDERED = /^(\d+)([.)])\s+(.*)$/

export function parseLine(line: string): ParsedLine {
  const base: ParsedLine = {
    indent: '', kind: 'plain', bulletChar: '-', ordinal: 0, delim: '.',
    checked: false, body: line, markerLen: 0,
  }
  let m = RE_HEADING.exec(line)
  if (m) {
    return { ...base, kind: (`h${m[1].length}`) as LineKind, body: m[2], markerLen: line.length - m[2].length }
  }
  m = RE_QUOTE.exec(line)
  if (m) return { ...base, kind: 'quote', body: m[1], markerLen: line.length - m[1].length }
  m = RE_CHECK.exec(line)
  if (m) {
    return {
      ...base, indent: m[1], kind: 'check', bulletChar: m[2] as '-' | '*',
      checked: m[3].toLowerCase() === 'x', body: m[4], markerLen: line.length - m[1].length - m[4].length,
    }
  }
  m = RE_BULLET.exec(line)
  if (m) {
    return {
      ...base, indent: m[1], kind: 'bullet', bulletChar: m[2] as '-' | '*',
      body: m[3], markerLen: line.length - m[1].length - m[3].length,
    }
  }
  m = RE_ORDERED.exec(line)
  if (m) {
    return {
      ...base, kind: 'ordered', ordinal: Number(m[1]), delim: m[2] as '.' | ')',
      body: m[3], markerLen: line.length - m[3].length,
    }
  }
  const indent = /^(\s*)/.exec(line)![1]
  return { ...base, indent, body: line.slice(indent.length) }
}

/** 줄을 다른 종류로 다시 쓴다. 들여쓰기는 불릿·체크·일반만 보존(렌더러가 ^ 고정인 종류는 제거) */
export function renderLine(p: ParsedLine, kind: LineKind): string {
  switch (kind) {
    case 'h1': return `# ${p.body}`
    case 'h2': return `## ${p.body}`
    case 'h3': return `### ${p.body}`
    case 'quote': return `> ${p.body}`
    case 'ordered': return `${p.ordinal > 0 ? p.ordinal : 1}${p.delim} ${p.body}`
    case 'bullet': return `${p.indent}${p.bulletChar} ${p.body}`
    case 'check': return `${p.indent}${p.bulletChar} [${p.checked ? 'x' : ' '}] ${p.body}`
    default: return `${p.indent}${p.body}`
  }
}

// ── 감싸기 토글 ──────────────────────────────────────────────────────────
export type WrapMark = {
  prefix: string; suffix: string; placeholder: string
  fence?: { open: string; close: string }
}
export const MARK = {
  bold: { prefix: '**', suffix: '**', placeholder: '굵게' },
  italic: { prefix: '*', suffix: '*', placeholder: '기울임' },
  strike: { prefix: '~~', suffix: '~~', placeholder: '취소선' },
  code: { prefix: '`', suffix: '`', placeholder: '코드', fence: { open: '```', close: '```' } },
} as const satisfies Record<string, WrapMark>

export function toggleWrap(sel: Sel, mark: WrapMark): Edit {
  const { value } = sel
  let { start, end } = sel
  // 1) 가장자리 공백을 민다 — 기울임은 공백으로 시작하면 렌더되지 않는다
  while (start < end && /\s/.test(value[start])) start++
  while (end > start && /\s/.test(value[end - 1])) end--

  const plen = mark.prefix.length
  const slen = mark.suffix.length
  const picked = value.slice(start, end)

  // 2) 여러 줄 선택 + 펜스 지원 → 코드블록
  if (mark.fence && picked.includes('\n')) {
    let open = `${mark.fence.open}\n`
    let close = `\n${mark.fence.close}`
    let prefixPad = 0
    if (start > 0 && value[start - 1] !== '\n') { open = `\n${open}`; prefixPad = 1 }
    if (end < value.length && value[end] !== '\n') close = `${close}\n`
    const nextValue = value.slice(0, start) + open + picked + close + value.slice(end)
    const selStart = start + mark.fence.open.length + 1 + prefixPad
    return { nextValue, nextSelStart: selStart, nextSelEnd: selStart + picked.length }
  }

  // 3) 해제 — 바깥 감싸기
  if (value.slice(start - plen, start) === mark.prefix && value.slice(end, end + slen) === mark.suffix) {
    const nextValue = value.slice(0, start - plen) + picked + value.slice(end + slen)
    return { nextValue, nextSelStart: start - plen, nextSelEnd: end - plen }
  }
  // 3) 해제 — 안쪽 포함
  if (picked.length > plen + slen && picked.startsWith(mark.prefix) && picked.endsWith(mark.suffix)) {
    const inner = picked.slice(plen, picked.length - slen)
    const nextValue = value.slice(0, start) + inner + value.slice(end)
    return { nextValue, nextSelStart: start, nextSelEnd: start + inner.length }
  }

  // 4) 빈 선택
  if (start === end) {
    // 캐럿이 빈 마커 쌍 사이면 쌍을 제거
    if (value.slice(start - plen, start) === mark.prefix && value.slice(start, start + slen) === mark.suffix) {
      const nextValue = value.slice(0, start - plen) + value.slice(start + slen)
      return { nextValue, nextSelStart: start - plen, nextSelEnd: start - plen }
    }
    // 플레이스홀더 삽입 + 선택 — 빈 마크(****)는 렌더러가 그리지 못한다
    const nextValue = value.slice(0, start) + mark.prefix + mark.placeholder + mark.suffix + value.slice(end)
    return { nextValue, nextSelStart: start + plen, nextSelEnd: start + plen + mark.placeholder.length }
  }

  // 5) 감싸기
  const nextValue = value.slice(0, start) + mark.prefix + picked + mark.suffix + value.slice(end)
  return { nextValue, nextSelStart: start + plen, nextSelEnd: end + plen }
}

// ── 줄 범위 유틸 ─────────────────────────────────────────────────────────
function lineRange(value: string, start: number, end: number) {
  const lineStart = value.lastIndexOf('\n', start - 1) + 1
  // 선택 끝이 줄 머리(이전 문자 \n)면 마지막 빈 줄은 영향권에서 제외
  const effEnd = end > start && value[end - 1] === '\n' ? end - 1 : end
  let lineEnd = value.indexOf('\n', effEnd)
  if (lineEnd === -1) lineEnd = value.length
  return { lineStart, lineEnd }
}

// ── 줄 접두사 토글 ───────────────────────────────────────────────────────
export function togglePrefix(sel: Sel, kind: Exclude<LineKind, 'plain'>): Edit {
  const { value, start, end } = sel
  const { lineStart, lineEnd } = lineRange(value, start, end)
  const block = value.slice(lineStart, lineEnd)
  const lines = block.split('\n')
  const parsed = lines.map(parseLine)
  const allSame = parsed.every((p) => p.kind === kind)
  const target: LineKind = allSame ? 'plain' : kind

  let ordinal = 0
  const nextLines = parsed.map((p) => {
    if (target === 'ordered') return renderLine({ ...p, ordinal: ++ordinal }, 'ordered')
    return renderLine(p, target)
  })
  const nextBlock = nextLines.join('\n')
  const nextValue = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd)

  // 캐럿 보정 — 첫 줄의 마커 길이 변화만큼 밀고, 마커 안으로 들어가면 마커 끝으로
  const firstDelta = nextLines[0].length - lines[0].length
  const firstMarkerLen = parseLine(nextLines[0]).markerLen + parseLine(nextLines[0]).indent.length
  const nextStart = Math.max(lineStart + firstMarkerLen, Math.min(start + firstDelta, nextValue.length))
  const totalDelta = nextBlock.length - block.length
  const nextEnd = end > start ? Math.min(end + totalDelta, lineStart + nextBlock.length) : nextStart
  return { nextValue, nextSelStart: nextStart, nextSelEnd: Math.max(nextStart, nextEnd) }
}

// ── 삽입 계열 ────────────────────────────────────────────────────────────
const RE_URL = /^https?:\/\/\S+$/

export function insertLink(sel: Sel): Edit {
  const { value, start, end } = sel
  const picked = value.slice(start, end)
  let text = '텍스트'
  let url = 'url'
  let selectUrl = true
  if (picked && RE_URL.test(picked)) {
    url = picked
    selectUrl = false // 텍스트를 선택
  } else if (picked) {
    text = picked
  }
  const inserted = `[${text}](${url})`
  const nextValue = value.slice(0, start) + inserted + value.slice(end)
  const selStart = selectUrl ? start + 1 + text.length + 2 : start + 1
  const selLen = selectUrl ? url.length : text.length
  return { nextValue, nextSelStart: selStart, nextSelEnd: selStart + selLen }
}

export function insertDivider(sel: Sel): Edit {
  const { value, start } = sel
  const before = start === 0 || value[start - 1] === '\n' ? '' : '\n'
  const atEnd = start >= value.length || value[start] === '\n'
  const inserted = `${before}---\n${atEnd ? '' : ''}`
  const nextValue = value.slice(0, start) + inserted + value.slice(start)
  const caret = start + inserted.length
  return { nextValue, nextSelStart: caret, nextSelEnd: caret }
}

// ── Enter 목록 이어쓰기 ──────────────────────────────────────────────────
export function continueList(sel: Sel): MaybeEdit {
  const { value, start } = sel
  const lineStart = value.lastIndexOf('\n', start - 1) + 1
  let lineEnd = value.indexOf('\n', start)
  if (lineEnd === -1) lineEnd = value.length
  const p = parseLine(value.slice(lineStart, lineEnd))
  if (p.kind !== 'bullet' && p.kind !== 'check' && p.kind !== 'ordered') return null
  if (start < lineStart + p.indent.length + p.markerLen) return null // 캐럿이 마커 안

  // 빈 항목에서 Enter = 목록 종료 (항목 제거 + 빈 줄)
  if (p.body.trim() === '') {
    const nextValue = `${value.slice(0, lineStart)}\n${value.slice(lineEnd)}`
    return { nextValue, nextSelStart: lineStart + 1, nextSelEnd: lineStart + 1 }
  }

  const marker =
    p.kind === 'check' ? `${p.indent}${p.bulletChar} [ ] `
    : p.kind === 'bullet' ? `${p.indent}${p.bulletChar} `
    : `${p.ordinal + 1}${p.delim} `
  const nextValue = `${value.slice(0, start)}\n${marker}${value.slice(start)}`
  const caret = start + 1 + marker.length
  return { nextValue, nextSelStart: caret, nextSelEnd: caret }
}

// ── Tab 들여쓰기 (렌더러의 2칸 1단 상한) ─────────────────────────────────
export function indentLines(sel: Sel, dir: 1 | -1): MaybeEdit {
  const { value, start, end } = sel
  const { lineStart, lineEnd } = lineRange(value, start, end)
  const lines = value.slice(lineStart, lineEnd).split('\n')

  // 목록 블록의 첫 줄 판정용: 영향 범위 바로 앞 줄
  const prevLineStart = value.lastIndexOf('\n', lineStart - 2) + 1
  const prevLine = lineStart > 0 ? value.slice(prevLineStart, lineStart - 1) : null
  const prevIsList = prevLine !== null && ['bullet', 'check', 'ordered'].includes(parseLine(prevLine).kind)

  let changed = false
  const nextLines = lines.map((line, i) => {
    const p = parseLine(line)
    if (dir === 1) {
      // 들여쓰기: 불릿만(체크는 렌더러가 들여쓰기 무시, 번호는 깨짐), 2칸 미만만, 블록 첫 줄 제외
      const isFirstOfBlock = i === 0 && !prevIsList
      if (p.kind !== 'bullet' || p.indent.length >= 2 || isFirstOfBlock) return line
      changed = true
      return `  ${line}`
    }
    // 내어쓰기: 불릿·체크의 선행 공백을 최대 2칸 제거
    if ((p.kind !== 'bullet' && p.kind !== 'check') || p.indent.length === 0) return line
    changed = true
    return line.slice(Math.min(2, p.indent.length))
  })
  if (!changed) return null

  const nextBlock = nextLines.join('\n')
  const nextValue = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd)
  const firstDelta = nextLines[0].length - lines[0].length
  const totalDelta = nextBlock.length - value.slice(lineStart, lineEnd).length
  const nextStart = Math.max(lineStart, start + firstDelta)
  const nextEnd = end > start ? end + totalDelta : nextStart
  return { nextValue, nextSelStart: nextStart, nextSelEnd: Math.max(nextStart, nextEnd) }
}

// ── 선택 기능 ────────────────────────────────────────────────────────────
/** 문서에서 n번째(0부터) 체크박스 줄의 [ ]↔[x]를 반전. 범위 밖이면 원본 그대로 */
export function toggleCheckboxAt(value: string, index: number): string {
  let seen = 0
  return value
    .split('\n')
    .map((line) => {
      const m = RE_CHECK.exec(line)
      if (!m) return line
      if (seen++ !== index) return line
      const flipped = m[3].toLowerCase() === 'x' ? ' ' : 'x'
      return `${m[1]}${m[2]} [${flipped}] ${m[4]}`
    })
    .join('\n')
}

/** 선택 위에 URL을 붙여넣으면 [선택](URL) 링크로 — 그 외엔 null(기본 붙여넣기) */
export function pasteOverSelection(sel: Sel, clipboard: string): MaybeEdit {
  const { value, start, end } = sel
  if (start === end) return null
  const url = clipboard.trim()
  if (!RE_URL.test(url)) return null
  const text = value.slice(start, end)
  const inserted = `[${text}](${url})`
  const nextValue = value.slice(0, start) + inserted + value.slice(end)
  const caret = start + inserted.length
  return { nextValue, nextSelStart: caret, nextSelEnd: caret }
}
