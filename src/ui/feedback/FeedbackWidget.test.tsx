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

  it('플로팅 버튼 배지는 마지막 열람 이후의 새 소식 수이고, 열람하면 꺼진다', () => {
    window.localStorage.clear()
    seedAs('박대리', (me) => [
      post({ id: 'f1', partId: me.partId, createdAt: '2026-12-08T01:00:00.000Z' }),
      post({ id: 'f2', partId: me.partId, status: 'APPLIED', createdAt: '2026-12-08T02:00:00.000Z' }),
    ])
    render(<FeedbackWidget />)
    const fab = () => screen.getByRole('button', { name: /개선 요청/ })
    expect(fab().textContent).toContain('2') // 아직 안 본 새 글 2건 (상태 무관)
    fireEvent.click(fab()) // 열람
    fireEvent.click(screen.getByRole('button', { name: '닫기' }))
    expect(fab().textContent).not.toContain('2') // 열람했으니 꺼진다
  })

  it('리스트의 요청 필터 칩에 미처리 건수가 보인다', () => {
    seedAs('박대리', (me) => [
      post({ id: 'f1', partId: me.partId }),
      post({ id: 'f2', partId: me.partId }),
      post({ id: 'f3', partId: me.partId, status: 'APPLIED' }),
    ])
    render(<FeedbackWidget />)
    openBoard()
    expect(screen.getByRole('button', { name: '필터: 요청' }).textContent).toContain('(2)')
  })

  it('작성자는 상세에서 글을 바로 수정하고 (수정됨)이 남는다', () => {
    seedAs('박대리', (me) => [post({ id: 'f1', partId: me.partId, authorId: me.id })])
    render(<FeedbackWidget />)
    openBoard()
    fireEvent.click(screen.getByText('저장 오류'))
    fireEvent.click(screen.getByRole('button', { name: '글 수정' }))
    fireEvent.change(screen.getByLabelText('글 제목 수정'), { target: { value: '고친 제목' } })
    fireEvent.change(screen.getByLabelText('글 내용 수정'), { target: { value: '고친 내용' } })
    fireEvent.click(screen.getByRole('button', { name: '수정 저장' }))
    const f = useAppStore.getState().data.feedback[0]
    expect(f.title).toBe('고친 제목')
    expect(f.editedAt).toBeDefined()
    expect(screen.getAllByText(/수정됨/).length).toBeGreaterThan(0)
  })

  it('답글도 작성자가 바로 수정할 수 있다', () => {
    seedAs('박대리', (me) => [post({
      id: 'f1', partId: me.partId, authorId: me.id,
      replies: [{ id: 'r1', authorId: me.id, authorName: '박대리', body: '원답글', createdAt: '2026-12-08T00:00:00.000Z' }],
    })])
    render(<FeedbackWidget />)
    openBoard()
    fireEvent.click(screen.getByText('저장 오류'))
    fireEvent.click(screen.getByRole('button', { name: '답글 수정' }))
    fireEvent.change(screen.getByLabelText('답글 내용 수정'), { target: { value: '고친 답글' } })
    fireEvent.click(screen.getByRole('button', { name: '답글 수정 저장' }))
    expect(useAppStore.getState().data.feedback[0].replies[0].body).toBe('고친 답글')
  })
})

describe('게시판 마크다운 (작성 경험 개편)', () => {
  afterEach(() => cleanup())

  it('본문이 마크다운으로 렌더되고, 기존 평문 글은 줄바꿈이 그대로 보인다', () => {
    seedAs('박대리', (me) => [
      post({ id: 'f1', partId: me.partId, title: '서식 글', body: '# 재현 절차\n- [ ] 로그인' }),
      post({ id: 'f2', partId: me.partId, title: '평문 글', body: '줄1\n줄2' }),
    ])
    render(<FeedbackWidget />)
    openBoard()
    fireEvent.click(screen.getByText('서식 글'))
    expect(screen.getByRole('heading', { name: '재현 절차' })).toBeInTheDocument()
    fireEvent.click(screen.getByText('← 목록'))
    fireEvent.click(screen.getByText('평문 글'))
    const para = screen.getByText(/줄1/) // joinLines가 텍스트·<br>를 한 문단에 섞는다
    expect(para.querySelector('br')).not.toBeNull()
  })

  it('답글 입력에도 서식 툴바(dense)가 있다', () => {
    seedAs('박대리', (me) => [post({ id: 'f1', partId: me.partId })])
    render(<FeedbackWidget />)
    openBoard()
    fireEvent.click(screen.getByText('저장 오류'))
    expect(screen.getByRole('toolbar', { name: '답글 서식' })).toBeInTheDocument()
  })
})

describe('게시판 닫기 접근성', () => {
  afterEach(() => cleanup())

  it('스크롤 위치와 무관하게 보이는 하단 닫기 버튼이 있다', () => {
    seedAs('박대리')
    render(<FeedbackWidget />)
    openBoard()
    const bottomClose = screen.getByRole('button', { name: '게시판 닫기' })
    expect(bottomClose).toBeInTheDocument()
    fireEvent.click(bottomClose)
    expect(screen.queryByText('개선 요청 게시판')).toBeNull()
  })
})

describe('모달 포털', () => {
  afterEach(() => cleanup())

  it('모달은 버튼이 어디에 있든 문서 최상위(body)에 뜬다 — 헤더 backdrop-blur에 갇히지 않게', () => {
    seedAs('박대리')
    const { container } = render(<FeedbackWidget />)
    openBoard()
    const dialog = screen.getByRole('dialog', { name: '개선 요청 게시판' })
    expect(container.contains(dialog)).toBe(false) // 포털 — 트리거 위치와 분리
  })
})

describe('실수 클릭 보호', () => {
  afterEach(() => cleanup())

  it('모달 바깥(배경)을 클릭해도 닫히지 않는다 — 입력 중 내용 보호', () => {
    seedAs('박대리')
    render(<FeedbackWidget />)
    openBoard()
    const dialog = screen.getByRole('dialog', { name: '개선 요청 게시판' })
    fireEvent.click(dialog.parentElement!) // 배경 오버레이 클릭
    expect(screen.getByRole('dialog', { name: '개선 요청 게시판' })).toBeInTheDocument()
  })
})
