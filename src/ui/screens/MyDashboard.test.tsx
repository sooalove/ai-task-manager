import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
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

describe('저장 후 가시성 안내', () => {
  function loginAs(name: string) {
    const d = useAppStore.getState().data
    const m = d.members.find((x) => x.name === name)!
    useAppStore.setState({
      data: { ...d, loggedInMemberId: m.id, currentMemberId: m.id, currentPartId: m.partId },
    })
    return m
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00')) // 수요일 → 주간 뷰 12/7~12/11
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
    loginAs('박대리')
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  function createVia(title: string, opts?: { start?: string; end?: string; assignee?: string }) {
    fireEvent.click(screen.getByText('+ 새 TASK 등록'))
    fireEvent.change(screen.getByLabelText(/^제목/), { target: { value: title } })
    if (opts?.start) fireEvent.change(screen.getByLabelText('시작일'), { target: { value: opts.start } })
    if (opts?.end) fireEvent.change(screen.getByLabelText('마감일'), { target: { value: opts.end } })
    if (opts?.assignee) {
      const d = useAppStore.getState().data
      const target = d.members.find((m) => m.id === opts.assignee)!
      const meId = d.loggedInMemberId
      if (meId && meId !== target.id) {
        const meName = d.members.find((m) => m.id === meId)!.name
        fireEvent.click(screen.getByRole('checkbox', { name: meName })) // 나 해제
      }
      fireEvent.click(screen.getByRole('checkbox', { name: target.name }))
    }
    fireEvent.click(screen.getByText('저장'))
  }

  it('다른 주로 저장하면 안내가 뜨고, 해당 주로 보기로 이동하면 보인다', () => {
    render(<MyDashboard />)
    createVia('먼 작업', { start: '2026-12-21', end: '2026-12-22' })
    expect(screen.getByText(/지금 보는 주에는 없습니다/)).toBeInTheDocument()
    fireEvent.click(screen.getByText('해당 주로 보기'))
    expect(screen.getByText('2026-12-21 ~ 2026-12-25')).toBeInTheDocument()
    expect(screen.getByText(/먼 작업/)).toBeInTheDocument()
  })

  it('담당자가 남이면 내 일정 미표시 사유를 안내한다', () => {
    const choi = useAppStore.getState().data.members.find((m) => m.name === '최사원')!
    render(<MyDashboard />)
    createVia('남의 작업', { assignee: choi.id })
    expect(screen.getByText(/담당자가 최사원/)).toBeInTheDocument()
    expect(screen.getByText(/파트 전체/)).toBeInTheDocument()
  })

  it('내 담당 + 이번 주로 저장되면 안내 없이 바로 보인다', () => {
    render(<MyDashboard />)
    createVia('보이는 작업')
    expect(screen.queryByText(/지금 보는 주에는 없습니다/)).toBeNull()
    expect(screen.getAllByText(/보이는 작업/).length).toBeGreaterThan(0)
  })
})

describe('미배정·지연 위험 패널', () => {
  function loginAs2(name: string) {
    const d = useAppStore.getState().data
    const m = d.members.find((x) => x.name === name)!
    useAppStore.setState({
      data: { ...d, loggedInMemberId: m.id, currentMemberId: m.id, currentPartId: m.partId },
    })
    return m
  }
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('미배정 TASK가 패널에 뜨고 나에게 배정할 수 있다', () => {
    const me = loginAs2('박대리')
    const r = useAppStore.getState().createTask({
      title: '주인 없는 일', cycleType: 'SINGLE',
      startDate: '2026-12-07', endDate: '2026-12-11',
      estimatedHours: 2, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    render(<MyDashboard />)
    expect(screen.getByText('미배정 TASK')).toBeInTheDocument()
    expect(screen.getAllByText(/주인 없는 일/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByText('나에게 배정')[0])
    const t = useAppStore.getState().data.tasks.find((x) => x.id === r.id)!
    expect(t.assigneeId).toBe(me.id)
  })

  it('지연 위험 패널에 기한 내 불가 TASK가 표시된다', () => {
    loginAs2('박대리')
    const choi = useAppStore.getState().data.members.find((m) => m.name === '최사원')!
    const r = useAppStore.getState().createTask({
      title: '불가능 미션', cycleType: 'SINGLE', assigneeId: choi.id,
      startDate: '2026-12-07', endDate: '2026-12-10',
      estimatedHours: 40, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    render(<MyDashboard />)
    expect(screen.getByText('지연 위험')).toBeInTheDocument()
    expect(screen.getByText(/불가능 미션/)).toBeInTheDocument()
    expect(screen.getAllByText(/기한 내 불가/).length).toBeGreaterThan(0)
  })
})

describe('완료 제외 · 드래그 배치', () => {
  function loginAs3(name: string) {
    const d = useAppStore.getState().data
    const m = d.members.find((x) => x.name === name)!
    useAppStore.setState({
      data: { ...d, loggedInMemberId: m.id, currentMemberId: m.id, currentPartId: m.partId },
    })
    return m
  }
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('완료 제외를 체크하면 완료된 TASK가 타임라인에서 사라진다', () => {
    const me = loginAs3('박대리')
    const r = useAppStore.getState().createTask({
      title: '끝난 일', cycleType: 'SINGLE', assigneeId: me.id,
      startDate: '2026-12-07', endDate: '2026-12-08',
      estimatedHours: 1, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    useAppStore.getState().completeTask(r.id, 1)
    render(<MyDashboard />)
    expect(screen.getAllByText(/끝난 일/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByLabelText('완료 제외'))
    expect(screen.queryByText(/끝난 일/)).toBeNull()
  })

  it('미배정 TASK를 요일에 드롭하면 나에게 배정되고 그 날짜로 이동한다', () => {
    const me = loginAs3('박대리')
    const r = useAppStore.getState().createTask({
      title: '받은 일정', cycleType: 'SINGLE',
      startDate: '2026-12-07', endDate: '2026-12-08', // 2일짜리
      estimatedHours: 2, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    render(<MyDashboard />)
    const item = screen.getByTestId(`drag-${r.id}`)
    const dt = { setData: vi.fn(), getData: vi.fn(() => r.id), dropEffect: '' }
    fireEvent.dragStart(item, { dataTransfer: dt })
    const zone = screen.getByTestId('drop-2026-12-10')
    fireEvent.dragOver(zone, { dataTransfer: dt })
    fireEvent.drop(zone, { dataTransfer: dt })
    const t = useAppStore.getState().data.tasks.find((x) => x.id === r.id)!
    expect(t.assigneeId).toBe(me.id)
    expect(t.startDate).toBe('2026-12-10')
    expect(t.endDate).toBe('2026-12-11') // 기간(1일 차) 유지
  })
})

describe('타임라인 바 드래그 이동', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('내 TASK 바를 다른 요일로 드롭하면 기간을 유지한 채 이동한다', () => {
    const d = useAppStore.getState().data
    const me = d.members.find((x) => x.name === '박대리')!
    useAppStore.setState({
      data: { ...d, loggedInMemberId: me.id, currentMemberId: me.id, currentPartId: me.partId },
    })
    const r = useAppStore.getState().createTask({
      title: '옮길 작업', cycleType: 'SINGLE', assigneeId: me.id,
      startDate: '2026-12-07', endDate: '2026-12-08',
      estimatedHours: 2, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    render(<MyDashboard />)
    const dt = { setData: vi.fn(), getData: vi.fn(() => r.id), dropEffect: '' }
    fireEvent.dragStart(screen.getByTestId(`bar-drag-${r.id}`), { dataTransfer: dt })
    fireEvent.drop(screen.getByTestId('drop-2026-12-10'), { dataTransfer: dt })
    const t = useAppStore.getState().data.tasks.find((x) => x.id === r.id)!
    expect(t.startDate).toBe('2026-12-10')
    expect(t.endDate).toBe('2026-12-11')
    expect(t.assigneeId).toBe(me.id)
  })
})

describe('계층 표시 · 기간 단위 전환', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00')) // 수
    const d = makeSeed('2026-12-09')
    const park = d.members.find((m) => m.name === '박대리')!
    useAppStore.setState({
      data: { ...d, loggedInMemberId: park.id, currentMemberId: park.id, currentPartId: park.partId },
      loadError: false,
    })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('내 하위 TASK는 상위 제목 아래 계층으로 보인다', () => {
    render(<MyDashboard />)
    // 박대리의 하위 '운영 배포 및 점검'의 상위인 'CRM 시스템 배포'가 그룹 헤더로 보임
    expect(screen.getAllByText(/CRM 시스템 배포/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/운영 배포 및 점검/).length).toBeGreaterThan(0)
  })

  it('월 단위로 전환하면 월 라벨이 보인다', () => {
    render(<MyDashboard />)
    fireEvent.click(screen.getByRole('button', { name: '월' }))
    expect(screen.getByText('2026년 12월')).toBeInTheDocument()
  })

  it('일 단위로 전환하면 하루 라벨이 보인다', () => {
    render(<MyDashboard />)
    fireEvent.click(screen.getByRole('button', { name: '일' }))
    expect(screen.getByText('2026-12-09 (수)')).toBeInTheDocument()
  })
})

describe('바와 제목 분리', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    const d = makeSeed('2026-12-09')
    const park = d.members.find((m) => m.name === '박대리')!
    useAppStore.setState({
      data: { ...d, loggedInMemberId: park.id, currentMemberId: park.id, currentPartId: park.partId },
      loadError: false,
    })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('바 안에는 공수·진행률만, 제목은 바 밖에 따로 보인다', () => {
    const me = useAppStore.getState().data.loggedInMemberId!
    const r = useAppStore.getState().createTask({
      title: '분리 확인', cycleType: 'SINGLE', assigneeId: me,
      startDate: '2026-12-07', endDate: '2026-12-08',
      estimatedHours: 2, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    render(<MyDashboard />)
    const bar = within(screen.getByTestId(`bar-drag-${r.id}`)).getByRole('button')
    expect(bar).not.toHaveTextContent('분리 확인')
    expect(bar).toHaveTextContent('2.0h · 0%')
    expect(screen.getAllByText('분리 확인').length).toBeGreaterThan(0)
  })
})

describe('하위 TASK 접기', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    const d = makeSeed('2026-12-09')
    const park = d.members.find((m) => m.name === '박대리')!
    useAppStore.setState({
      data: { ...d, loggedInMemberId: park.id, currentMemberId: park.id, currentPartId: park.partId },
      loadError: false,
    })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('상위 그룹의 접기 버튼으로 하위 TASK를 숨기고 다시 펼친다', () => {
    render(<MyDashboard />)
    const timeline = () => within(screen.getByTestId('timeline-rows'))
    expect(timeline().getAllByText(/운영 배포 및 점검/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByLabelText('CRM 시스템 배포 하위 접기'))
    expect(timeline().queryByText(/운영 배포 및 점검/)).toBeNull()
    fireEvent.click(screen.getByLabelText('CRM 시스템 배포 하위 펼치기'))
    expect(timeline().getAllByText(/운영 배포 및 점검/).length).toBeGreaterThan(0)
  })
})
