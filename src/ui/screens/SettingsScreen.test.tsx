import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeSeed } from '../../data/seed'
import { useAppStore } from '../../store/useAppStore'
import { SettingsScreen } from './SettingsScreen'
import { resetSessionView } from '../usePeriod'

function loginAs(name: string) {
  const d = useAppStore.getState().data
  const m = d.members.find((x) => x.name === name)!
  useAppStore.setState({
    data: { ...d, loggedInMemberId: m.id, currentMemberId: m.id, currentPartId: m.partId },
  })
  return m
}

describe('SettingsScreen 로그인 연동', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => cleanup())

  it('내 비밀번호를 설정할 수 있다', async () => {
    const me = loginAs('박대리')
    render(<SettingsScreen />)
    fireEvent.change(screen.getByLabelText(/새 비밀번호/), { target: { value: '1234' } })
    fireEvent.click(screen.getByText('비밀번호 설정'))
    await waitFor(() => {
      const m = useAppStore.getState().data.members.find((x) => x.id === me.id)!
      expect(m.passwordHash).toBeDefined()
    })
  })

  it('본인 행에는 제거 버튼이 없다', () => {
    loginAs('박대리')
    render(<SettingsScreen />)
    const rows = screen.getAllByText(/^👤/)
    expect(rows.length).toBeGreaterThan(1)
    const removeButtons = screen.getAllByText('제거')
    // 데이터파트 구성원 3명 중 본인 제외 2명만 제거 가능
    expect(removeButtons).toHaveLength(2)
  })

  it('파트장이 초기화하면 사번1234!로 되돌아가고 다시 변경 대상이 된다', async () => {
    loginAs('김파트장')
    const d = useAppStore.getState().data
    const park = d.members.find((m) => m.name === '박대리')!
    useAppStore.setState({
      data: {
        ...d,
        members: d.members.map((m) =>
          (m.id === park.id ? { ...m, passwordHash: 'abc', mustChangePassword: false } : m)),
      },
    })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<SettingsScreen />)
    fireEvent.click(screen.getAllByText('비밀번호 초기화')[0])
    await waitFor(() => {
      const m = useAppStore.getState().data.members.find((x) => x.id === park.id)!
      expect(m.mustChangePassword).toBe(true)
      expect(m.passwordHash).not.toBe('abc') // 사번1234! 해시로 교체
    })
    confirmSpy.mockRestore()
  })

  it('구성원 추가는 사번 6자리를 요구하고, 초기 비밀번호를 안내한다', () => {
    loginAs('김파트장')
    render(<SettingsScreen />)
    fireEvent.change(screen.getByLabelText('새 구성원 이름'), { target: { value: '신입' } })
    fireEvent.change(screen.getByLabelText('새 구성원 사번'), { target: { value: '12345' } })
    fireEvent.click(screen.getByText('추가'))
    expect(screen.getByText(/사번은 숫자 6자리입니다/)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('새 구성원 사번'), { target: { value: '555555' } })
    fireEvent.click(screen.getByText('추가'))
    expect(screen.getByText(/초기 비밀번호는 5555551234! 입니다/)).toBeInTheDocument()

    const made = useAppStore.getState().data.members.find((m) => m.name === '신입')!
    expect(made.employeeNo).toBe('555555')
    expect(made.mustChangePassword).toBe(true)
  })

  it('이미 쓰는 사번은 거부한다', () => {
    loginAs('김파트장')
    render(<SettingsScreen />)
    fireEvent.change(screen.getByLabelText('새 구성원 이름'), { target: { value: '중복' } })
    fireEvent.change(screen.getByLabelText('새 구성원 사번'), { target: { value: '200002' } }) // 박대리
    fireEvent.click(screen.getByText('추가'))
    expect(screen.getByText(/이미 등록된 사번입니다/)).toBeInTheDocument()
    expect(useAppStore.getState().data.members.some((m) => m.name === '중복')).toBe(false)
  })

  it('새 파트는 파트장 이름과 함께 만든다', () => {
    loginAs('김파트장')
    render(<SettingsScreen />)
    fireEvent.change(screen.getByPlaceholderText('새 파트 이름'), { target: { value: '신설파트' } })
    fireEvent.change(screen.getByPlaceholderText('파트장 이름'), { target: { value: '신임장' } })
    fireEvent.click(screen.getByText('파트 추가'))
    const d = useAppStore.getState().data
    const part = d.parts.find((p) => p.name === '신설파트')
    expect(part).toBeDefined()
    expect(d.members.find((m) => m.partId === part!.id)).toMatchObject({ name: '신임장', role: 'LEADER' })
  })
})

describe('SettingsScreen TASK 속성', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
    loginAs('김파트장')
  })
  afterEach(() => cleanup())

  it('속성을 정의하면 설정에 저장된다', () => {
    render(<SettingsScreen />)
    fireEvent.click(screen.getByText('+ 속성 추가'))
    fireEvent.change(screen.getByLabelText('속성 이름'), { target: { value: '업무구분' } })
    fireEvent.change(screen.getByLabelText('세부 항목 1'), { target: { value: '운영' } })
    fireEvent.click(screen.getByText('+ 세부 항목'))
    fireEvent.change(screen.getByLabelText('세부 항목 2'), { target: { value: '개발' } })
    fireEvent.click(screen.getByText('속성 저장'))

    const d = useAppStore.getState().data
    const s = d.settings.find((x) => x.partId === d.currentPartId)!
    expect(s.customFields).toHaveLength(1)
    expect(s.customFields[0]).toMatchObject({ name: '업무구분', isHeader: true })
    expect(s.customFields[0].options.map((o) => o.label)).toEqual(['운영', '개발'])
  })

  it('이름 없이 저장하면 오류를 보여주고 저장하지 않는다', () => {
    render(<SettingsScreen />)
    fireEvent.click(screen.getByText('+ 속성 추가'))
    fireEvent.change(screen.getByLabelText('세부 항목 1'), { target: { value: '운영' } })
    fireEvent.click(screen.getByText('속성 저장'))
    expect(screen.getByText('속성 이름을 입력하세요.')).toBeInTheDocument()
    const d = useAppStore.getState().data
    expect(d.settings.find((x) => x.partId === d.currentPartId)!.customFields).toHaveLength(0)
  })

  it('속성을 삭제하면 TASK에 지정된 값도 지워진다', () => {
    const store = useAppStore.getState()
    store.saveCustomField({ name: '업무구분', isHeader: true, options: [{ label: '운영' }] })
    let d = useAppStore.getState().data
    const field = d.settings.find((x) => x.partId === d.currentPartId)!.customFields[0]
    const task = d.tasks.find((t) => t.partId === d.currentPartId && !t.parentTaskId)!
    useAppStore.setState({
      data: {
        ...useAppStore.getState().data,
        tasks: useAppStore.getState().data.tasks.map((t) =>
          t.id === task.id ? { ...t, customFields: { [field.id]: field.options[0].id } } : t),
      },
    })

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<SettingsScreen />)
    fireEvent.click(screen.getByText('삭제'))
    confirmSpy.mockRestore()

    d = useAppStore.getState().data
    expect(d.settings.find((x) => x.partId === d.currentPartId)!.customFields).toHaveLength(0)
    expect(d.tasks.find((t) => t.id === task.id)!.customFields ?? {}).toEqual({})
  })
})

describe('설정 알림은 동작한 섹션에만 표시된다 (H3)', () => {
  beforeEach(() => {
    resetSessionView()
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
    loginAs('김파트장')
  })
  afterEach(() => cleanup())

  it('파트 추가 오류는 파트 섹션에만, 오류 톤으로 표시된다', () => {
    render(<SettingsScreen />)
    fireEvent.click(screen.getByText('파트 추가'))
    const note = screen.getByText(/새 파트 이름과 파트장 이름을 모두 입력하세요/)
    expect(note).toBeInTheDocument()
    expect(note.className).toContain('text-risk-text') // 오류는 위험 색
    // 파트 섹션(파트 이름 입력칸)과 같은 카드 안에 있어야 한다
    const partSection = screen.getByDisplayValue('데이터파트').closest('section')
    expect(partSection).toContainElement(note)
  })

  it('비밀번호 성공 메시지는 비밀번호 섹션에만 표시된다', async () => {
    render(<SettingsScreen />)
    fireEvent.change(screen.getByLabelText(/새 비밀번호/), { target: { value: '1234' } })
    fireEvent.click(screen.getByText('비밀번호 설정'))
    const note = await screen.findByText(/비밀번호를 설정했습니다/)
    const pwSection = screen.getByText('내 비밀번호').closest('section')
    expect(pwSection).toContainElement(note)
    expect(note.className).toContain('text-load-ok-text') // 성공 톤
  })
})

describe('서버 모드 권한 가드 (2차 진단 P1-②·⑪)', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(async () => {
    const { setServerMode } = await import('../../data/backend')
    setServerMode(false)
    cleanup()
  })

  it('파트원에게는 초기화·가져오기·구성원 제거가 잠긴다', async () => {
    const { setServerMode } = await import('../../data/backend')
    setServerMode(true)
    loginAs('박대리') // MEMBER
    render(<SettingsScreen />)
    expect(screen.queryByText('데모 데이터로 초기화')).toBeNull()
    expect(screen.queryByText('가져오기')).toBeNull()
    expect(screen.queryByText('제거')).toBeNull()
    expect(screen.getAllByText(/파트장 전용/).length).toBeGreaterThan(0)
  })

  it('파트장에게는 운영 컨트롤이 그대로 보인다', async () => {
    const { setServerMode } = await import('../../data/backend')
    setServerMode(true)
    loginAs('김파트장') // LEADER
    render(<SettingsScreen />)
    expect(screen.getByText('데모 데이터로 초기화')).toBeInTheDocument()
    expect(screen.getByText('가져오기')).toBeInTheDocument()
    expect(screen.queryByText(/파트장 전용/)).toBeNull()
  })

  it('서버 모드에서는 파트 추가가 숨는다 (파트 격리)', async () => {
    const { setServerMode } = await import('../../data/backend')
    setServerMode(true)
    loginAs('김파트장')
    render(<SettingsScreen />)
    expect(screen.queryByText('파트 추가')).toBeNull()
  })
})

describe('신규 TASK 기본 양식', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => cleanup())

  it('설정에서 TASK 기본 양식을 정의하면 저장된다', () => {
    loginAs('김파트장')
    render(<SettingsScreen />)
    fireEvent.click(screen.getByRole('button', { name: 'TASK 기본 양식 작성' }))
    fireEvent.change(screen.getByLabelText('TASK 기본 양식'), { target: { value: '# 배경\n\n# 확인 사항' } })
    const d = useAppStore.getState().data
    const s = d.settings.find((x) => x.partId === d.currentPartId)!
    expect(s.taskDescriptionTemplate).toBe('# 배경\n\n# 확인 사항')
  })
})

describe('엑셀 대량 등록', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => cleanup())

  it('양식 내려받기와 파일 업로드 입력이 있다', () => {
    loginAs('김파트장')
    render(<SettingsScreen />)
    expect(screen.getByText('엑셀 대량 등록')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /빈 양식 내려받기/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /현재 TASK 엑셀 내려받기/ })).toBeInTheDocument()
    expect(screen.getByLabelText('엑셀 파일 선택')).toBeInTheDocument()
  })
})

describe('서버 백업 버튼', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); cleanup() })

  it('지금 서버 백업을 누르면 저장된 파일명을 알려주고 목록을 갱신한다', async () => {
    const backendMod = await import('../../data/backend')
    vi.spyOn(backendMod, 'isServerMode').mockReturnValue(true)
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true, status: 200,
      json: async () => (String(url).endsWith('/api/backup')
        ? { file: 'manual-2026-12-19T10-00-00.db' }
        : { backups: [{ name: 'manual-2026-12-19T10-00-00.db', kind: '수동', size: 40960, mtime: 1 }] }),
    })))
    loginAs('김파트장')
    render(<SettingsScreen />)
    fireEvent.click(screen.getByRole('button', { name: /지금 서버 백업/ }))
    expect(await screen.findByText(/백업 저장됨: manual-2026-12-19T10-00-00\.db/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('수동')).toBeInTheDocument())
  })
})
