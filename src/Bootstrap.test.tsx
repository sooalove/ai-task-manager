import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Bootstrap } from './Bootstrap'

const ok = (value: unknown) => ({ ok: true, status: 200, json: async () => value })

describe('서버 전용 모드 — 단독(localStorage) 모드 없음', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    window.localStorage.clear()
  })

  it('서버가 없으면 단독 모드로 빠지지 않고 연결 실패 화면을 보여준다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('conn refused') }))
    render(<Bootstrap />)
    expect(await screen.findByText(/서버에 연결할 수 없습니다/, {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '다시 연결' })).toBeInTheDocument()
    // 단독 모드의 흔적이 없어야 한다 — 파트 선택 로그인도, 데모 데이터도 없음
    expect(screen.queryByLabelText('파트 선택')).toBeNull()
    expect(screen.queryByText(/김파트장/)).toBeNull()
  })

  it('다시 연결을 누르면 재시도해서 서버 로그인으로 들어간다', async () => {
    let up = false
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (!up) throw new Error('down')
      if (url.includes('/api/health')) return ok({ ok: true, empty: true })
      throw new Error(`unexpected ${url}`)
    }))
    render(<Bootstrap />)
    await screen.findByText(/서버에 연결할 수 없습니다/, {}, { timeout: 4000 })
    up = true
    fireEvent.click(screen.getByRole('button', { name: '다시 연결' }))
    // empty 서버 → 최초 설정(파트·파트장 만들기) 화면
    expect(await screen.findByText(/초기 비밀번호는/)).toBeInTheDocument()
  })

  it('일시적인 접속 실패는 자동 재시도로 넘어간다', async () => {
    let calls = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls += 1
      if (calls <= 2) throw new Error('flaky') // 처음 2번 실패
      if (url.includes('/api/health')) return ok({ ok: true, empty: true })
      throw new Error(`unexpected ${url}`)
    }))
    render(<Bootstrap />)
    expect(await screen.findByText(/초기 비밀번호는/, {}, { timeout: 5000 })).toBeInTheDocument()
    expect(calls).toBeGreaterThanOrEqual(3)
  })
})
