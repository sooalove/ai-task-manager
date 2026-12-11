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

  it('앱 제목을 렌더링한다', () => {
    render(<App />)
    expect(screen.getByText('업무 일정·리소스 관리')).toBeInTheDocument()
  })

  it('로그아웃 상태면 로그인 화면이 뜨고 네비는 보이지 않는다', () => {
    render(<App />)
    expect(screen.getByLabelText('파트 선택')).toBeInTheDocument()
    expect(screen.queryByText('내 일정')).toBeNull()
  })

  it('저장 데이터 손상(loadError) 시 로그인 게이트 앞에서 복구 화면이 뜬다', () => {
    useAppStore.setState({ data: emptyData(), loadError: true })
    render(<App />)
    expect(screen.getByText(/저장된 데이터를 읽지 못했습니다/)).toBeInTheDocument()
    expect(screen.getByText('가져오기')).toBeInTheDocument()
    // 데모 초기화로 복구하면 로그인 화면으로 복귀
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(screen.getByText('데모 데이터로 초기화'))
    expect(useAppStore.getState().loadError).toBe(false)
    expect(screen.getByLabelText('파트 선택')).toBeInTheDocument()
    confirmSpy.mockRestore()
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
