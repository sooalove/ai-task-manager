import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeSeed } from '../data/seed'
import { useAppStore } from '../store/useAppStore'
import { hashPassword } from '../data/auth'
import { LoginScreen } from './LoginScreen'

describe('LoginScreen', () => {
  beforeEach(() => {
    useAppStore.setState({ data: { ...makeSeed('2026-12-09'), loggedInMemberId: undefined }, loadError: false })
  })
  afterEach(() => cleanup())

  it('비밀번호 없는 구성원은 클릭으로 바로 로그인된다', async () => {
    render(<LoginScreen />)
    fireEvent.click(screen.getByText('박대리'))
    await waitFor(() => {
      const d = useAppStore.getState().data
      expect(d.members.find((m) => m.id === d.loggedInMemberId)?.name).toBe('박대리')
    })
  })

  it('파트를 바꾸면 그 파트 구성원만 보인다', () => {
    render(<LoginScreen />)
    expect(screen.getByText('박대리')).toBeInTheDocument()
    const crm = useAppStore.getState().data.parts.find((p) => p.name === 'CRM파트')!
    fireEvent.change(screen.getByLabelText('파트 선택'), { target: { value: crm.id } })
    expect(screen.queryByText('박대리')).toBeNull()
    expect(screen.getByText('이팀장')).toBeInTheDocument()
  })

  it('비밀번호 있는 구성원은 입력란이 뜨고, 오답은 에러·정답은 로그인', async () => {
    const d = useAppStore.getState().data
    const park = d.members.find((m) => m.name === '박대리')!
    const hash = await hashPassword('1234')
    useAppStore.setState({
      data: {
        ...d,
        members: d.members.map((m) => (m.id === park.id ? { ...m, passwordHash: hash } : m)),
      },
    })
    render(<LoginScreen />)
    fireEvent.click(screen.getByText('박대리'))
    const input = await screen.findByLabelText('비밀번호')
    fireEvent.change(input, { target: { value: '9999' } })
    fireEvent.click(screen.getByText('로그인'))
    await screen.findByText('비밀번호가 올바르지 않습니다.')
    expect(useAppStore.getState().data.loggedInMemberId).toBeUndefined()
    fireEvent.change(input, { target: { value: '1234' } })
    fireEvent.click(screen.getByText('로그인'))
    await waitFor(() => expect(useAppStore.getState().data.loggedInMemberId).toBe(park.id))
  })
})
