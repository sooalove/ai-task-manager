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
})
