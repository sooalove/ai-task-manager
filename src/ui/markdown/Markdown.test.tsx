import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Markdown } from './Markdown'

describe('Markdown 렌더러 (노션 본문 수준 서브셋)', () => {
  afterEach(() => cleanup())

  it('제목(#, ##, ###)을 헤딩으로 렌더한다', () => {
    render(<Markdown text={'# 큰제목\n## 중간제목\n### 작은제목'} />)
    expect(screen.getByRole('heading', { level: 1, name: '큰제목' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '중간제목' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: '작은제목' })).toBeInTheDocument()
  })

  it('굵게·기울임·취소선·인라인 코드를 렌더한다', () => {
    render(<Markdown text={'**굵게** *기울임* ~~취소~~ `코드`'} />)
    expect(screen.getByText('굵게').tagName).toBe('STRONG')
    expect(screen.getByText('기울임').tagName).toBe('EM')
    expect(screen.getByText('취소').tagName).toBe('DEL')
    expect(screen.getByText('코드').tagName).toBe('CODE')
  })

  it('불릿·번호 목록을 렌더한다', () => {
    render(<Markdown text={'- 하나\n- 둘\n\n1. 첫째\n2. 둘째'} />)
    expect(screen.getByText('하나').closest('ul')).not.toBeNull()
    expect(screen.getByText('둘').closest('ul')).not.toBeNull()
    expect(screen.getByText('첫째').closest('ol')).not.toBeNull()
  })

  it('체크박스 목록(- [ ] / - [x])을 렌더한다', () => {
    render(<Markdown text={'- [ ] 할 일\n- [x] 한 일'} />)
    expect(screen.getByText('할 일').closest('li')!.textContent).toContain('☐')
    expect(screen.getByText('한 일').closest('li')!.textContent).toContain('☑')
  })

  it('인용·코드블록·구분선을 렌더한다', () => {
    const { container } = render(<Markdown text={'> 인용문\n\n```\nconst a = 1\n```\n\n---'} />)
    expect(screen.getByText('인용문').closest('blockquote')).not.toBeNull()
    expect(container.querySelector('pre')!.textContent).toContain('const a = 1')
    expect(container.querySelector('hr')).not.toBeNull()
  })

  it('링크는 새 탭 a 태그가 되고, http(s) 외 스킴은 링크가 되지 않는다', () => {
    render(<Markdown text={'[가이드](https://example.com) 그리고 [위험](javascript:alert(1))'} />)
    const a = screen.getByRole('link', { name: '가이드' })
    expect(a).toHaveAttribute('href', 'https://example.com')
    expect(a).toHaveAttribute('target', '_blank')
    expect(screen.queryByRole('link', { name: '위험' })).toBeNull()
  })

  it('문단 내 줄바꿈은 <br>, 빈 줄은 문단 분리', () => {
    const { container } = render(<Markdown text={'첫 줄\n둘째 줄\n\n새 문단'} />)
    const ps = container.querySelectorAll('p')
    expect(ps).toHaveLength(2)
    expect(ps[0].querySelector('br')).not.toBeNull()
    expect(ps[1].textContent).toBe('새 문단')
  })

  it('HTML 태그는 이스케이프되어 텍스트로 보인다 (XSS 방지)', () => {
    const { container } = render(<Markdown text={'<img src=x onerror=alert(1)> 평문'} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('<img src=x onerror=alert(1)> 평문')
  })

  it('빈 문자열이면 아무것도 그리지 않는다', () => {
    const { container } = render(<Markdown text="" />)
    expect(container.textContent).toBe('')
  })
})

describe('중첩 목록 (2차 진단 M19)', () => {
  afterEach(() => cleanup())

  it('들여쓴 불릿은 상위 항목의 중첩 목록이 된다', () => {
    render(<Markdown text={'- 상위 항목\n  - 하위 항목'} />)
    const child = screen.getByText('하위 항목').closest('li')!
    const parentLi = screen.getByText('상위 항목').closest('li')!
    expect(parentLi.contains(child)).toBe(true) // 하위가 상위 li 안의 중첩 ul에
  })
})
