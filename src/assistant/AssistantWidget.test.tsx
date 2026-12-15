import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeSeed } from '../data/seed'
import { useAppStore } from '../store/useAppStore'
import { AssistantWidget } from './AssistantWidget'

function login(name: string) {
  const d = useAppStore.getState().data
  const m = d.members.find((x) => x.name === name)!
  useAppStore.setState({
    data: { ...d, loggedInMemberId: m.id, currentMemberId: m.id, currentPartId: m.partId },
  })
  return m
}

describe('업무 비서 위젯', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => { vi.useRealTimers(); cleanup() })

  it('비서 버튼에 챙길 일 개수가 배지로 뜨고, 열면 오늘 브리핑이 보인다', () => {
    login('박대리')
    render(<AssistantWidget />)
    fireEvent.click(screen.getByRole('button', { name: '업무 비서' }))
    expect(screen.getByText('오늘 브리핑')).toBeInTheDocument()
    expect(screen.getByText(/오늘 할 일/)).toBeInTheDocument()
  })

  it('브리핑을 확인하면 사라지고, 다시 열어도 나오지 않는다 (기억)', () => {
    login('박대리')
    const { unmount } = render(<AssistantWidget />)
    fireEvent.click(screen.getByRole('button', { name: '업무 비서' }))
    fireEvent.click(screen.getByRole('button', { name: '확인: 오늘 브리핑' }))
    expect(screen.queryByText('오늘 브리핑')).toBeNull()
    unmount()
    render(<AssistantWidget />)
    fireEvent.click(screen.getByRole('button', { name: '업무 비서' }))
    expect(screen.queryByText('오늘 브리핑')).toBeNull()
  })

  it('다른 사람이 내게 TASK를 배정하면 알려준다', () => {
    const me = login('박대리')
    render(<AssistantWidget />) // 첫 실행 — 기존 TASK는 조용히 기준선으로 삼는다
    expect(screen.queryByText(/새로 배정된 TASK/)).toBeNull()
    const r = useAppStore.getState().createTask({
      title: '긴급 데이터 추출', cycleType: 'SINGLE', assigneeId: me.id,
      startDate: '2026-12-09', endDate: '2026-12-10',
      estimatedHours: 2, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    fireEvent.click(screen.getByRole('button', { name: '업무 비서' }))
    expect(screen.getByText('새로 배정된 TASK가 있습니다')).toBeInTheDocument()
    expect(screen.getByText(/긴급 데이터 추출/)).toBeInTheDocument()
  })

  it('업무 종료 1시간 전부터 퇴근 전 브리핑이 나온다', () => {
    vi.setSystemTime(new Date('2026-12-09T17:10:00'))
    login('박대리')
    render(<AssistantWidget />)
    fireEvent.click(screen.getByRole('button', { name: '업무 비서' }))
    expect(screen.getByText('퇴근 전 브리핑')).toBeInTheDocument()
  })
})
