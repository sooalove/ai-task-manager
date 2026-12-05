import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Modal } from './Modal'

describe('Modal 접근성 (M12)', () => {
  afterEach(() => cleanup())

  it('포커스가 모달 밖(body)에 있어도 Esc로 닫힌다', () => {
    const onClose = vi.fn()
    render(<Modal title="테스트" onClose={onClose}><p>내용</p></Modal>)
    document.body.focus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('dialog 역할과 aria-modal이 설정된다', () => {
    render(<Modal title="가용 시간" onClose={() => {}}><p>내용</p></Modal>)
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAttribute('aria-label', '가용 시간')
  })

  it('열릴 때 모달 안의 첫 조작 요소로 포커스가 들어온다', () => {
    render(
      <Modal title="테스트" onClose={() => {}}>
        <input aria-label="첫 입력" />
      </Modal>,
    )
    expect(document.activeElement).toBe(screen.getByLabelText('첫 입력'))
  })

  it('Tab이 마지막 요소에서 첫 요소로 순환한다 (포커스 트랩)', () => {
    render(
      <Modal title="테스트" onClose={() => {}}>
        <input aria-label="첫 입력" />
        <button>마지막</button>
      </Modal>,
    )
    const last = screen.getByText('마지막')
    last.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    // 닫기(✕)가 첫 포커스 대상 — 모달 밖으로 나가지 않는다
    expect(document.activeElement).toBe(screen.getByLabelText('닫기'))
  })
})
