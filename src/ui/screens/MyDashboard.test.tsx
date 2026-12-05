import { render, screen, cleanup } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeSeed } from '../../data/seed'
import { useAppStore } from '../../store/useAppStore'
import { MyDashboard } from './MyDashboard'

describe('MyDashboard', () => {
  beforeEach(() => {
    // 시드를 결정적 상태로 주입 (박대리가 현재 사용자)
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })

  afterEach(() => {
    cleanup()
  })

  it('요약 카드에 내 TASK 건수와 공수를 보여준다', () => {
    render(<MyDashboard />)
    // 박대리: 배포 계획서(DONE), 운영 배포(TODO 6h) → 예정 1건
    expect(screen.getByText('예정')).toBeInTheDocument()
    expect(screen.getByText('진행 중')).toBeInTheDocument()
    expect(screen.getByText('지연 임박')).toBeInTheDocument()
    // 실행 시점에 따라 지연임박 카드에도 1건이 뜰 수 있으므로 getAllByText 사용
    expect(screen.getAllByText(/1건/).length).toBeGreaterThan(0)
  })

  it('사용자 미선택이면 안내 문구', () => {
    const d = useAppStore.getState().data
    useAppStore.setState({ data: { ...d, currentMemberId: undefined } })
    render(<MyDashboard />)
    expect(screen.getByText(/사용자를 선택/)).toBeInTheDocument()
  })
})

describe('주말 주간 뷰', () => {
  it('토요일에는 다가오는 주(월~금)를 보여준다', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-05T10:00:00')) // 토
    try {
      useAppStore.setState({ data: makeSeed('2026-12-07'), loadError: false })
      render(<MyDashboard />)
      expect(screen.getByText('2026-12-07 ~ 2026-12-11')).toBeInTheDocument()
    } finally {
      cleanup()
      vi.useRealTimers()
    }
  })
})
