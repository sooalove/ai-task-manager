import { describe, expect, it } from 'vitest'
import {
  MARK, continueList, indentLines, insertDivider, insertLink, parseLine,
  pasteOverSelection, renderLine, toggleCheckboxAt, togglePrefix, toggleWrap,
} from './editing'

const sel = (value: string, start: number, end = start) => ({ value, start, end })

describe('parseLine / renderLine — 렌더러 정규식과 동일한 줄 해석', () => {
  it('7종 kind를 해석한다', () => {
    expect(parseLine('## 제목').kind).toBe('h2')
    expect(parseLine('> 인용').kind).toBe('quote')
    expect(parseLine('- [x] 한 일')).toMatchObject({ kind: 'check', checked: true, body: '한 일' })
    expect(parseLine('  - 중첩')).toMatchObject({ kind: 'bullet', indent: '  ', body: '중첩' })
    expect(parseLine('3) 셋째')).toMatchObject({ kind: 'ordered', ordinal: 3, delim: ')' })
    expect(parseLine('그냥 글').kind).toBe('plain')
  })

  it('렌더러와 어긋나지 않는다 — "- [ ]"(끝 공백 없음)는 check가 아니다', () => {
    expect(parseLine('- [ ]').kind).not.toBe('check')
  })

  it('renderLine: 교체 시 들여쓰기 정책 — 불릿·체크는 보존, 번호·인용·제목은 제거', () => {
    const p = parseLine('  - 중첩')
    expect(renderLine(p, 'check')).toBe('  - [ ] 중첩')
    expect(renderLine(p, 'ordered')).toBe('1. 중첩')
    expect(renderLine(p, 'quote')).toBe('> 중첩')
    expect(renderLine(p, 'plain')).toBe('  중첩')
  })
})

describe('toggleWrap — 감싸기 토글 (GitHub식)', () => {
  it('선택을 감싼다', () => {
    expect(toggleWrap(sel('안녕 세상', 3, 5), MARK.bold))
      .toEqual({ nextValue: '안녕 **세상**', nextSelStart: 5, nextSelEnd: 7 })
  })
  it('바깥에 이미 감싸져 있으면 해제한다', () => {
    expect(toggleWrap(sel('안녕 **세상**', 5, 7), MARK.bold))
      .toEqual({ nextValue: '안녕 세상', nextSelStart: 3, nextSelEnd: 5 })
  })
  it('선택 안쪽에 마크가 포함돼 있으면 해제한다', () => {
    expect(toggleWrap(sel('안녕 **세상**', 3, 9), MARK.bold))
      .toEqual({ nextValue: '안녕 세상', nextSelStart: 3, nextSelEnd: 5 })
  })
  it('선택이 없으면 플레이스홀더를 넣고 선택한다 (빈 **** 금지 — 렌더러가 못 그림)', () => {
    expect(toggleWrap(sel('안녕 ', 3), MARK.bold))
      .toEqual({ nextValue: '안녕 **굵게**', nextSelStart: 5, nextSelEnd: 7 })
  })
  it('캐럿이 빈 마커 쌍 사이면 쌍을 제거한다', () => {
    expect(toggleWrap(sel('안녕 ****', 5), MARK.bold))
      .toEqual({ nextValue: '안녕 ', nextSelStart: 3, nextSelEnd: 3 })
  })
  it('선택 가장자리 공백은 감싸기 전에 민다 (기울임은 공백 시작이면 렌더 불가)', () => {
    expect(toggleWrap(sel('안녕 세상', 2, 5), MARK.italic))
      .toEqual({ nextValue: '안녕 *세상*', nextSelStart: 4, nextSelEnd: 6 })
  })
  it('여러 줄 선택 + 코드는 펜스 코드블록이 된다', () => {
    expect(toggleWrap(sel('a\nb', 0, 3), MARK.code))
      .toEqual({ nextValue: '```\na\nb\n```', nextSelStart: 4, nextSelEnd: 7 })
  })
})

describe('togglePrefix — 줄 접두사 토글', () => {
  it('켜기: 줄 앞에 마커를 붙인다', () => {
    expect(togglePrefix(sel('할 일', 2), 'bullet'))
      .toMatchObject({ nextValue: '- 할 일', nextSelStart: 4 })
  })
  it('끄기: 전부 같은 종류면 해제한다', () => {
    expect(togglePrefix(sel('- 할 일', 4), 'bullet').nextValue).toBe('할 일')
  })
  it('교체: 다른 종류 마커면 바꾼다 (불릿 → 체크, 들여쓰기 보존)', () => {
    expect(togglePrefix(sel('  - 중첩', 6), 'check').nextValue).toBe('  - [ ] 중첩')
  })
  it('제목 레벨 교체: # → ##', () => {
    expect(togglePrefix(sel('# 제목', 3), 'h2').nextValue).toBe('## 제목')
    expect(togglePrefix(sel('## 제목', 4), 'h2').nextValue).toBe('제목')
  })
  it('여러 줄: 하나라도 다르면 전부 적용, 번호는 1..N으로 매긴다', () => {
    expect(togglePrefix(sel('a\nb\nc', 0, 5), 'ordered').nextValue).toBe('1. a\n2. b\n3. c')
    expect(togglePrefix(sel('- a\n할 일', 0, 8), 'bullet').nextValue).toBe('- a\n- 할 일')
  })
  it('선택 끝이 줄 머리면 마지막 빈 줄은 영향권에서 뺀다', () => {
    expect(togglePrefix(sel('a\nb\n', 0, 4), 'bullet').nextValue).toBe('- a\n- b\n')
  })
})

describe('insertLink / insertDivider', () => {
  it('선택이 URL이면 주소 자리에 넣고 텍스트를 선택한다', () => {
    const r = insertLink(sel('https://a.io', 0, 12))
    expect(r.nextValue).toBe('[텍스트](https://a.io)')
    expect(r.nextValue.slice(r.nextSelStart, r.nextSelEnd)).toBe('텍스트')
  })
  it('선택이 일반 텍스트면 텍스트 자리에 넣고 url을 선택한다', () => {
    const r = insertLink(sel('가이드', 0, 3))
    expect(r.nextValue).toBe('[가이드](url)')
    expect(r.nextValue.slice(r.nextSelStart, r.nextSelEnd)).toBe('url')
  })
  it('선택이 없으면 전체 틀을 넣고 url을 선택한다', () => {
    const r = insertLink(sel('', 0))
    expect(r.nextValue).toBe('[텍스트](url)')
    expect(r.nextValue.slice(r.nextSelStart, r.nextSelEnd)).toBe('url')
  })
  it('구분선은 항상 독립 줄이 된다 (렌더러가 줄 전체를 비교)', () => {
    expect(insertDivider(sel('안녕', 2)).nextValue).toBe('안녕\n---\n')
    expect(insertDivider(sel('안녕\n', 3)).nextValue).toBe('안녕\n---\n')
  })
})

describe('continueList — Enter 목록 이어쓰기 (GitHub식)', () => {
  it('불릿·체크·번호를 이어 쓴다', () => {
    expect(continueList(sel('- 할 일', 5))!.nextValue).toBe('- 할 일\n- ')
    expect(continueList(sel('- [x] 완료', 8))!.nextValue).toBe('- [x] 완료\n- [ ] ')
    expect(continueList(sel('3) 셋째', 6))!.nextValue).toBe('3) 셋째\n4) ')
  })
  it('들여쓴 불릿은 들여쓰기를 유지한다', () => {
    expect(continueList(sel('  - 중첩', 6))!.nextValue).toBe('  - 중첩\n  - ')
  })
  it('빈 항목에서 Enter면 항목을 지우고 목록을 끝낸다', () => {
    const r = continueList(sel('- 할 일\n- ', 8))!
    expect(r.nextValue).toBe('- 할 일\n\n')
    expect(r.nextSelStart).toBe(7)
  })
  it('문단·인용에서는 개입하지 않는다 (null → 기본 Enter)', () => {
    expect(continueList(sel('일반 문단', 5))).toBeNull()
    expect(continueList(sel('> 인용', 4))).toBeNull()
  })
})

describe('indentLines — Tab 들여쓰기 (렌더러의 2단 상한 준수)', () => {
  it('두 번째 불릿부터 2칸 들여쓴다', () => {
    expect(indentLines(sel('- a\n- b', 6), 1)!.nextValue).toBe('- a\n  - b')
  })
  it('목록 첫 줄·2칸 초과·번호 목록은 거부한다 (null → Tab 포커스 이동 유지)', () => {
    expect(indentLines(sel('- a', 3), 1)).toBeNull()
    expect(indentLines(sel('- a\n  - b', 8), 1)).toBeNull()
    expect(indentLines(sel('1. a\n2. b', 8), 1)).toBeNull()
  })
  it('Shift+Tab은 체크박스 줄도 내어쓴다', () => {
    expect(indentLines(sel('- a\n  - [ ] b', 10), -1)!.nextValue).toBe('- a\n- [ ] b')
  })
})

describe('toggleCheckboxAt / pasteOverSelection (선택 기능)', () => {
  it('문서 n번째 체크박스를 반전시킨다', () => {
    const text = '- [ ] 하나\n\n글\n\n- [x] 둘'
    expect(toggleCheckboxAt(text, 0)).toBe('- [x] 하나\n\n글\n\n- [x] 둘')
    expect(toggleCheckboxAt(text, 1)).toBe('- [ ] 하나\n\n글\n\n- [ ] 둘')
    expect(toggleCheckboxAt(text, 9)).toBe(text) // 범위 밖은 원본
  })
  it('선택 위에 URL을 붙여넣으면 링크가 된다', () => {
    expect(pasteOverSelection(sel('가이드 참고', 0, 3), 'https://a.io')!.nextValue)
      .toBe('[가이드](https://a.io) 참고')
    expect(pasteOverSelection(sel('가이드', 0, 3), '그냥 글')).toBeNull()
    expect(pasteOverSelection(sel('가이드', 1), 'https://a.io')).toBeNull() // 선택 없음
  })
})
