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
