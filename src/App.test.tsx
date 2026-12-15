import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeSeed } from './data/seed'
import { emptyData } from './data/repository'
import { useAppStore } from './store/useAppStore'
import App from './App'
import { resetSessionView } from './ui/usePeriod'

describe('App', () => {
  beforeEach(() => {
    resetSessionView()
    // 시드 기준일로 시계 고정 — 실행 날짜가 지나며 시드 TASK가 '지연 임박'으로 바뀌지 않게 (결정적 렌더)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: { ...makeSeed('2026-12-09'), loggedInMemberId: undefined }, loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('로그인하면 앱 제목을 렌더링한다', () => {
    const d = useAppStore.getState().data
    const park = d.members.find((m) => m.name === '박대리')!
    useAppStore.setState({ data: { ...d, loggedInMemberId: park.id, currentMemberId: park.id, currentPartId: park.partId } })
    render(<App />)
    expect(screen.getByRole('heading', { level: 1, name: '합(HAP)' })).toBeInTheDocument()
  })

  it('로그인 전에는 아무것도 렌더하지 않는다 — 로그인·연결은 Bootstrap(서버 전용)이 맡는다', () => {
    const { container } = render(<App />)
    expect(container.firstChild).toBeNull()
    expect(screen.queryByText('내 일정')).toBeNull()
  })

  it('로그인 상태면 네비와 내 이름, 로그아웃 버튼이 보인다', () => {
    const d = useAppStore.getState().data
    const park = d.members.find((m) => m.name === '박대리')!
    useAppStore.setState({ data: { ...d, loggedInMemberId: park.id, currentMemberId: park.id, currentPartId: park.partId } })
    render(<App />)
    expect(screen.getByText('내 일정')).toBeInTheDocument()
    // 이름은 헤더 외에 대시보드 목록(지연 임박 담당자 등)에도 나올 수 있다 — 존재만 확인
    expect(screen.getAllByText(/박대리/).length).toBeGreaterThan(0)
    expect(screen.getByText('로그아웃')).toBeInTheDocument()
  })

  it('로그인 상태면 어느 화면에서나 개선 요청 플로팅 버튼이 보인다', () => {
    const d = useAppStore.getState().data
    const park = d.members.find((m) => m.name === '박대리')!
    useAppStore.setState({ data: { ...d, loggedInMemberId: park.id, currentMemberId: park.id, currentPartId: park.partId } })
    render(<App />)
    expect(screen.getByRole('button', { name: /개선 요청/ })).toBeInTheDocument()
    fireEvent.click(screen.getByText('설정'))
    expect(screen.getByRole('button', { name: /개선 요청/ })).toBeInTheDocument()
  })
})
