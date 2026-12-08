import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { makeSeed } from '../../data/seed'
import type { FeedbackPost, Member } from '../../types'
import { useAppStore } from '../../store/useAppStore'
import { FeedbackWidget } from './FeedbackWidget'

// 글은 로그인한 사람의 파트 기준으로 보이므로, 시드의 partId를 받아 글을 만든다
function seedAs(name: string, mkPosts: (me: Member) => FeedbackPost[] = () => []) {
  const data = makeSeed('2026-12-09')
  const me = data.members.find((m) => m.name === name)!
  useAppStore.setState({
    data: {
      ...data, feedback: mkPosts(me),
      loggedInMemberId: me.id, currentPartId: me.partId, currentMemberId: me.id,
    },
    loadError: false,
  })
  return me
}

function post(partial: Partial<FeedbackPost> & Pick<FeedbackPost, 'id' | 'partId'>): FeedbackPost {
  return {
    category: 'BUG', title: '저장 오류', body: '설정 저장이 안 됩니다.',
    status: 'REQUESTED', authorName: '박대리', replies: [],
    createdAt: '2026-12-08T00:00:00.000Z', updatedAt: '2026-12-08T00:00:00.000Z',
    ...partial,
  }
}

const openBoard = () => fireEvent.click(screen.getByRole('button', { name: /개선 요청/ }))

describe('개선 요청 게시판 위젯', () => {
  afterEach(() => cleanup())

  it('플로팅 버튼을 누르면 게시판 리스트가 열린다', () => {
    seedAs('박대리')
    render(<FeedbackWidget />)
    openBoard()
    expect(screen.getByText('개선 요청 게시판')).toBeInTheDocument()
    expect(screen.getByText(/등록된 요청이 없습니다/)).toBeInTheDocument()
  })

  it('새 요청을 작성하면 리스트에 상태 배지와 함께 나타난다', () => {
    seedAs('박대리')
    render(<FeedbackWidget />)
    openBoard()
    fireEvent.click(screen.getByText('새 요청'))
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '간트 색상 개선' } })
    fireEvent.change(screen.getByLabelText('내용'), { target: { value: '완료 TASK 색이 흐려서 잘 안 보입니다.' } })
    fireEvent.click(screen.getByText('등록'))
    expect(screen.getByText('간트 색상 개선')).toBeInTheDocument()
    expect(screen.getAllByText('요청').length).toBeGreaterThan(0)
    expect(useAppStore.getState().data.feedback[0].authorName).toBe('박대리')
  })

  it('글을 열어 본문을 보고 답글을 달 수 있다', () => {
    seedAs('박대리', (me) => [post({ id: 'f1', partId: me.partId, authorId: me.id })])
    render(<FeedbackWidget />)
    openBoard()
    fireEvent.click(screen.getByText('저장 오류'))
    expect(screen.getByText('설정 저장이 안 됩니다.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('답글'), { target: { value: '브라우저 콘솔 오류를 알려주세요.' } })
    fireEvent.click(screen.getByText('답글 등록'))
    expect(screen.getByText('브라우저 콘솔 오류를 알려주세요.')).toBeInTheDocument()
  })

  it('파트원에게는 상태 변경이 없고, 파트장은 상태를 바꿀 수 있다', () => {
    seedAs('박대리', (me) => [post({ id: 'f1', partId: me.partId })])
    render(<FeedbackWidget />)
    openBoard()
    fireEvent.click(screen.getByText('저장 오류'))
    expect(screen.queryByLabelText('상태 변경')).toBeNull()
    cleanup()

    const leader = seedAs('김파트장', (me) => [post({ id: 'f1', partId: me.partId })])
    expect(leader.role).toBe('LEADER')
    render(<FeedbackWidget />)
    openBoard()
    fireEvent.click(screen.getByText('저장 오류'))
    fireEvent.change(screen.getByLabelText('상태 변경'), { target: { value: 'APPLIED' } })
    expect(useAppStore.getState().data.feedback[0].status).toBe('APPLIED')
  })

  it('리스트 상태 필터로 좁혀 볼 수 있다', () => {
    seedAs('박대리', (me) => [
      post({ id: 'f1', partId: me.partId, title: '요청 글' }),
      post({ id: 'f2', partId: me.partId, title: '적용된 글', status: 'APPLIED' }),
    ])
    render(<FeedbackWidget />)
    openBoard()
    expect(screen.getByText('요청 글')).toBeInTheDocument()
    expect(screen.getByText('적용된 글')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '필터: 적용' }))
    expect(screen.queryByText('요청 글')).toBeNull()
    expect(screen.getByText('적용된 글')).toBeInTheDocument()
  })

  it('플로팅 버튼에 요청 상태 글 수가 배지로 보인다', () => {
    seedAs('박대리', (me) => [
      post({ id: 'f1', partId: me.partId }),
      post({ id: 'f2', partId: me.partId }),
      post({ id: 'f3', partId: me.partId, status: 'APPLIED' }),
    ])
    render(<FeedbackWidget />)
    expect(screen.getByRole('button', { name: /개선 요청/ }).textContent).toContain('2')
  })
})
