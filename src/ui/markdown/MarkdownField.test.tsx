import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MarkdownField } from './MarkdownField'

describe('MarkdownField 기본 크기', () => {
  afterEach(() => cleanup())

  it('입력 칸은 기본 12줄 — 작아서 입력할 맛이 안 나지 않게', () => {
    render(<MarkdownField name="상세 내용" value="" onChange={() => {}} />)
    expect(screen.getByLabelText('상세 내용')).toHaveAttribute('rows', '12')
  })

  it('rows를 명시하면 그 값을 쓴다', () => {
    render(<MarkdownField name="필요 사항" value="" onChange={() => {}} rows={6} />)
    expect(screen.getByLabelText('필요 사항')).toHaveAttribute('rows', '6')
  })

  it('미리보기 본문을 클릭하면 작성 모드로 전환된다 (노션처럼)', async () => {
    const { fireEvent } = await import('@testing-library/react')
    render(<MarkdownField name="상세 내용" value="본문입니다" onChange={() => {}} initialPreview />)
    expect(screen.queryByLabelText('상세 내용')).toBeNull() // 미리보기 상태
    fireEvent.click(screen.getByText('본문입니다'))
    expect(screen.getByLabelText('상세 내용')).toBeInTheDocument() // 작성 전환
  })

  it('미리보기 안의 링크 클릭은 편집으로 전환되지 않는다', async () => {
    const { fireEvent } = await import('@testing-library/react')
    render(<MarkdownField name="상세 내용" value="[가이드](https://example.com)" onChange={() => {}} initialPreview />)
    fireEvent.click(screen.getByRole('link', { name: '가이드' }))
    expect(screen.queryByLabelText('상세 내용')).toBeNull() // 미리보기 유지
  })
})

// ── GitHub식 작성 경험: 툴바·단축키·목록 이어쓰기 ──────────────────────

import { useState } from 'react'
import { fireEvent } from '@testing-library/react'
import { useAppStore } from '../../store/useAppStore'

function Harness({ initial = '', ...rest }: { initial?: string } & Partial<Parameters<typeof MarkdownField>[0]>) {
  const [v, setV] = useState(initial)
  return <MarkdownField name="상세 내용" value={v} onChange={setV} {...rest} />
}
const ta = () => screen.getByLabelText('상세 내용') as HTMLTextAreaElement

describe('MarkdownToolbar — GitHub식 서식 버튼', () => {
  afterEach(() => cleanup())

  it('굵게 버튼이 선택을 감싸고 안쪽 텍스트를 다시 선택한다', () => {
    render(<Harness initial="안녕 세상" />)
    const el = ta()
    el.focus()
    el.setSelectionRange(3, 5)
    fireEvent.click(screen.getByRole('button', { name: /^굵게/ }))
    expect(el.value).toBe('안녕 **세상**')
    expect([el.selectionStart, el.selectionEnd]).toEqual([5, 7])
  })

  it('선택이 없으면 플레이스홀더를 넣고 선택한다', () => {
    render(<Harness initial="" />)
    const el = ta()
    el.focus()
    el.setSelectionRange(0, 0)
    fireEvent.click(screen.getByRole('button', { name: /^링크/ }))
    expect(el.value).toBe('[텍스트](url)')
    expect(el.value.slice(el.selectionStart, el.selectionEnd)).toBe('url')
  })

  it('체크 목록 버튼은 렌더러가 요구하는 끝 공백까지 넣는다', () => {
    render(<Harness initial="할 일" />)
    const el = ta()
    el.focus()
    el.setSelectionRange(2, 2)
    fireEvent.click(screen.getByRole('button', { name: /^체크 목록/ }))
    expect(el.value).toBe('- [ ] 할 일')
  })

  it('미리보기에서는 툴바가 숨는다', () => {
    render(<Harness initial="본문" initialPreview />)
    expect(screen.queryByRole('toolbar')).toBeNull()
  })

  it('로빙 탭 인덱스 — 첫 버튼만 탭 정지점이다', () => {
    render(<Harness />)
    const buttons = Array.from(screen.getByRole('toolbar').querySelectorAll('button'))
    expect(buttons[0].tabIndex).toBe(0)
    expect(buttons.slice(1).every((b) => b.tabIndex === -1)).toBe(true)
  })

  it('dense 밀도에서는 제목·구분선이 빠진 8개 버튼이다', () => {
    render(<Harness density="dense" />)
    expect(screen.getByRole('toolbar').querySelectorAll('button')).toHaveLength(8)
  })
})

describe('키보드 — 단축키·목록 이어쓰기·IME 가드', () => {
  afterEach(() => cleanup())

  it('⌘/Ctrl+B가 굵게를 토글한다 (e.code 기준)', () => {
    render(<Harness initial="안녕 세상" />)
    const el = ta()
    el.focus()
    el.setSelectionRange(3, 5)
    fireEvent.keyDown(el, { code: 'KeyB', ctrlKey: true })
    expect(el.value).toBe('안녕 **세상**')
  })

  it('Enter가 불릿을 이어 쓰고, 빈 항목에서는 목록을 끝낸다', () => {
    render(<Harness initial="- 할 일" />)
    const el = ta()
    el.focus()
    el.setSelectionRange(5, 5)
    fireEvent.keyDown(el, { key: 'Enter' })
    expect(el.value).toBe('- 할 일\n- ')
    fireEvent.keyDown(el, { key: 'Enter' }) // 빈 항목에서 한 번 더
    expect(el.value).toBe('- 할 일\n\n')
  })

  it('문단에서 Enter는 개입하지 않는다 (기본 줄바꿈)', () => {
    render(<Harness initial="일반 문단" />)
    const el = ta()
    el.focus()
    el.setSelectionRange(5, 5)
    fireEvent.keyDown(el, { key: 'Enter' })
    expect(el.value).toBe('일반 문단') // preventDefault 안 함 — jsdom은 기본 입력을 안 하므로 값 불변
  })

  it('한글 조합 중 Enter는 글자 확정이다 — 목록을 만들지 않는다', () => {
    render(<Harness initial="- 할 일" />)
    const el = ta()
    el.focus()
    el.setSelectionRange(5, 5)
    fireEvent.keyDown(el, { key: 'Enter', isComposing: true, keyCode: 229 })
    expect(el.value).toBe('- 할 일')
  })

  it('Tab이 두 번째 불릿을 들여쓰고, 대상이 없으면 기본 동작(포커스 이동)을 막지 않는다', () => {
    render(<Harness initial={'- a\n- b'} />)
    const el = ta()
    el.focus()
    el.setSelectionRange(6, 6)
    fireEvent.keyDown(el, { key: 'Tab' })
    expect(el.value).toBe('- a\n  - b')
    el.setSelectionRange(2, 2) // 첫 줄 — 들여쓰기 거부 → 값 불변
    fireEvent.keyDown(el, { key: 'Tab' })
    expect(el.value).toBe('- a\n  - b')
  })

  it('선택 위에 URL을 붙여넣으면 링크가 된다', () => {
    render(<Harness initial="가이드 참고" />)
    const el = ta()
    el.focus()
    el.setSelectionRange(0, 3)
    fireEvent.paste(el, { clipboardData: { getData: () => 'https://a.io' } })
    expect(el.value).toBe('[가이드](https://a.io) 참고')
  })

  it('Esc는 escapeAction="preview"일 때만 미리보기로 전환한다', () => {
    render(<Harness initial="본문" escapeAction="preview" />)
    const el = ta()
    fireEvent.keyDown(el, { key: 'Escape' })
    expect(screen.queryByLabelText('상세 내용')).toBeNull() // 미리보기로
    expect(screen.getByText('본문')).toBeInTheDocument()
  })
})

describe('미리보기 체크박스 토글 (GitHub 태스크 리스트)', () => {
  afterEach(() => cleanup())

  it('미리보기에서 체크박스를 누르면 원문이 반전되고 작성 모드로 전환되지 않는다', () => {
    render(<Harness initial={'- [ ] 하나\n- [x] 둘'} initialPreview />)
    fireEvent.click(screen.getByRole('checkbox', { name: '하나' }))
    expect(screen.queryByLabelText('상세 내용')).toBeNull() // 미리보기 유지
    expect(screen.getByRole('checkbox', { name: '하나' })).toHaveAttribute('aria-checked', 'true')
  })
})

describe('MarkdownField 높이 조절 핸들', () => {
  afterEach(() => cleanup())

  it('하단 핸들을 드래그하면 입력창 높이가 따라온다', () => {
    render(<MarkdownField name="상세 내용" value="" onChange={() => {}} />)
    const handle = screen.getByRole('separator', { name: '상세 내용 입력창 높이 조절' })
    const ta = screen.getByLabelText('상세 내용') as HTMLTextAreaElement
    fireEvent.pointerDown(handle, { clientY: 100 })
    fireEvent.pointerMove(window, { clientY: 400 })
    fireEvent.pointerUp(window)
    expect(ta.style.height).toBe('300px') // jsdom의 시작 높이 0 + 300 이동
  })

  it('너무 작게는 줄어들지 않는다 (최소 높이 보장)', () => {
    render(<MarkdownField name="상세 내용" value="" onChange={() => {}} />)
    const handle = screen.getByRole('separator', { name: '상세 내용 입력창 높이 조절' })
    const ta = screen.getByLabelText('상세 내용') as HTMLTextAreaElement
    fireEvent.pointerDown(handle, { clientY: 100 })
    fireEvent.pointerMove(window, { clientY: 60 }) // 위로 끌어 줄이기 시도
    fireEvent.pointerUp(window)
    expect(ta.style.height).toBe('96px')
  })

  it('미리보기로 갔다 와도 조절한 높이가 유지된다', () => {
    render(<MarkdownField name="상세 내용" value="본문" onChange={() => {}} />)
    fireEvent.pointerDown(screen.getByRole('separator', { name: '상세 내용 입력창 높이 조절' }), { clientY: 0 })
    fireEvent.pointerMove(window, { clientY: 250 })
    fireEvent.pointerUp(window)
    fireEvent.click(screen.getByRole('button', { name: '상세 내용 미리보기' }))
    fireEvent.click(screen.getByRole('button', { name: '상세 내용 작성' }))
    expect((screen.getByLabelText('상세 내용') as HTMLTextAreaElement).style.height).toBe('250px')
  })
})

describe('MarkdownField 높이 상한', () => {
  afterEach(() => cleanup())

  it('화면보다 크게는 늘어나지 않는다 (뷰포트 60% 상한)', () => {
    render(<MarkdownField name="상세 내용" value="" onChange={() => {}} />)
    fireEvent.pointerDown(screen.getByRole('separator', { name: '상세 내용 입력창 높이 조절' }), { clientY: 0 })
    fireEvent.pointerMove(window, { clientY: 5000 }) // 바닥 끝까지 드래그
    fireEvent.pointerUp(window)
    const cap = Math.round(window.innerHeight * 0.6)
    expect((screen.getByLabelText('상세 내용') as HTMLTextAreaElement).style.height).toBe(`${cap}px`)
  })
})
