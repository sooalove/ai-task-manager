import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeSeed } from '../../data/seed'
import { useAppStore } from '../../store/useAppStore'
import { MyDashboard } from './MyDashboard'
import { resetSessionView } from '../usePeriod'

describe('MyDashboard', () => {
  beforeEach(() => {
    resetSessionView()
    // 시드를 결정적 상태로 주입 (박대리가 현재 사용자)
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })

  afterEach(() => {
    cleanup()
  })

  it('요약 카드에 내 TASK 건수와 공수를 보여준다', () => {
    render(<MyDashboard />)
    // 박대리: 배포 계획서(DONE), 운영 배포(TODO 6h) → 예정 1건
    // 범례에도 같은 낱말이 있어 getAllByText — 요약 카드 레이블 존재만 확인
    expect(screen.getAllByText('예정').length).toBeGreaterThan(0)
    expect(screen.getAllByText('진행 중').length).toBeGreaterThan(0)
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
    resetSessionView()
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
    expect(screen.getByText(/파트 전체 화면에서 확인/)).toBeInTheDocument()
  })

  it('내 담당 + 이번 주로 저장되면 안내 없이 바로 보인다', () => {
    render(<MyDashboard />)
    createVia('보이는 작업')
    expect(screen.queryByText(/지금 보는 주에는 없습니다/)).toBeNull()
    expect(screen.getAllByText(/보이는 작업/).length).toBeGreaterThan(0)
  })
})

describe('미배정·지연 임박 패널', () => {
  function loginAs2(name: string) {
    const d = useAppStore.getState().data
    const m = d.members.find((x) => x.name === name)!
    useAppStore.setState({
      data: { ...d, loggedInMemberId: m.id, currentMemberId: m.id, currentPartId: m.partId },
    })
    return m
  }
  beforeEach(() => {
    resetSessionView()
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
    expect(screen.getByText('챙겨야 할 TASK')).toBeInTheDocument()
    expect(screen.getAllByText(/주인 없는 일/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByText('나에게 배정')[0])
    const t = useAppStore.getState().data.tasks.find((x) => x.id === r.id)!
    expect(t.assigneeId).toBe(me.id)
  })

  it('지연 임박 패널에 기한 내 불가 TASK가 표시된다', () => {
    loginAs2('박대리')
    const choi = useAppStore.getState().data.members.find((m) => m.name === '최사원')!
    const r = useAppStore.getState().createTask({
      title: '불가능 미션', cycleType: 'SINGLE', assigneeId: choi.id,
      startDate: '2026-12-07', endDate: '2026-12-10',
      estimatedHours: 40, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    render(<MyDashboard />)
    expect(screen.getByText('챙겨야 할 TASK')).toBeInTheDocument()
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
    resetSessionView()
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
    resetSessionView()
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
    resetSessionView()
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
    resetSessionView()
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

  it('여러 날 바는 총 공수 대신 일자별 분량을 칸마다 보여준다 (3h·3일 → 1h/1h/1h)', () => {
    const me = useAppStore.getState().data.loggedInMemberId!
    const r = useAppStore.getState().createTask({
      title: '분배 확인', cycleType: 'SINGLE', assigneeId: me,
      startDate: '2026-12-09', endDate: '2026-12-11', // 영업일 3일
      estimatedHours: 3, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    render(<MyDashboard />)
    const bar = within(screen.getByTestId(`bar-drag-${r.id}`)).getByRole('button')
    expect(bar).not.toHaveTextContent('분배 확인') // 제목은 바 밖에
    expect(bar).not.toHaveTextContent('3.0h') // 총 공수가 아니라
    expect(within(bar).getAllByText('1h')).toHaveLength(3) // 날짜 칸마다 하루 분량
    expect(screen.getAllByText('분배 확인').length).toBeGreaterThan(0)
  })

  it('하루짜리 바는 기존처럼 공수·진행률을 보여준다', () => {
    const me = useAppStore.getState().data.loggedInMemberId!
    const r = useAppStore.getState().createTask({
      title: '하루 작업', cycleType: 'SINGLE', assigneeId: me,
      startDate: '2026-12-09', endDate: '2026-12-09',
      estimatedHours: 2, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    render(<MyDashboard />)
    const bar = within(screen.getByTestId(`bar-drag-${r.id}`)).getByRole('button')
    expect(bar).toHaveTextContent('2.0h · 0%')
  })
})

describe('하위 TASK 접기', () => {
  beforeEach(() => {
    resetSessionView()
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

describe('빈 상태 CTA와 일괄 저장 안내 (M5·H4)', () => {
  function loginAs(name: string) {
    const d = useAppStore.getState().data
    const m = d.members.find((x) => x.name === name)!
    useAppStore.setState({
      data: { ...d, loggedInMemberId: m.id, currentMemberId: m.id, currentPartId: m.partId },
    })
    return m
  }

  beforeEach(() => {
    resetSessionView()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('배정이 없으면 빈 상태에 등록 CTA가 나온다', () => {
    const me = loginAs('박대리')
    // 내 TASK를 모두 비운다
    const d = useAppStore.getState().data
    useAppStore.setState({
      data: { ...d, tasks: d.tasks.filter((t) => t.assigneeId !== me.id) },
    })
    render(<MyDashboard />)
    expect(screen.getByText('이 기간에 배정된 TASK가 없습니다.')).toBeInTheDocument()
    expect(screen.getByText('+ 이 기간에 TASK 등록')).toBeInTheDocument()
  })

  it('지난 기간에 미완료가 있으면 그 기간으로 가는 버튼이 나온다', () => {
    const me = loginAs('박대리')
    const d = useAppStore.getState().data
    useAppStore.setState({
      data: {
        ...d,
        tasks: [
          ...d.tasks.filter((t) => t.assigneeId !== me.id),
          {
            id: 'old1', partId: me.partId, cycleType: 'SINGLE', title: '지난 미완료',
            assigneeId: me.id, startDate: '2026-11-23', endDate: '2026-11-27',
            status: 'TODO', estimatedHours: 2, progress: 0, checklist: [],
            createdAt: '', updatedAt: '',
          },
        ],
      },
    })
    render(<MyDashboard />)
    fireEvent.click(screen.getByText(/이전 기간 미완료 1건 보기/))
    expect(screen.getAllByText(/지난 미완료/).length).toBeGreaterThan(0)
  })

  it('상위+하위 일괄 등록도 저장 안내에 걸린다 (하위가 남의 담당)', () => {
    loginAs('김파트장')
    const choi = useAppStore.getState().data.members.find((m) => m.name === '최사원')!
    render(<MyDashboard />)
    fireEvent.click(screen.getByText('+ 새 TASK 등록'))
    fireEvent.change(screen.getByLabelText(/^제목/), { target: { value: '묶음 작업' } })
    fireEvent.click(screen.getByText('+ 하위 행 추가'))
    fireEvent.change(screen.getByLabelText('하위 1 제목'), { target: { value: '하위A' } })
    // 하위 담당자를 최사원으로만 지정
    const d = useAppStore.getState().data
    d.members.filter((m) => m.partId === choi.partId).forEach((m) => {
      const box = screen.queryByLabelText(`하위 1 담당자 ${m.name}`) as HTMLInputElement | null
      if (box && box.checked !== (m.id === choi.id)) fireEvent.click(box)
    })
    fireEvent.click(screen.getByText('저장'))
    expect(screen.getByText(/하위 1건은 최사원 담당/)).toBeInTheDocument()
  })
})

describe('날짜별 수행시간 합계 헤더', () => {
  beforeEach(() => {
    resetSessionView()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('주간 뷰 날짜 아래에 내 TASK 일자별 분량 합계가 보인다 (가동률과 같은 분배)', () => {
    // 시드의 박대리: 운영 배포 및 점검 6h (12-09~12-10 영업일 2일 → 일 3h)
    render(<MyDashboard />)
    expect(screen.getAllByText('3h').length).toBeGreaterThan(0) // 12-09 헤더 합계
    // 분량 없는 날(기록 대상 아님)은 숫자를 만들지 않는다 — 12-11은 박대리 분량 0
    expect(screen.queryByText('0h')).toBeNull()
  })
})

describe('상위/하위 바 구분 (묶음 레일)', () => {
  beforeEach(() => {
    resetSessionView()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('주간 뷰에서 상위는 밀도 레일로, 하위는 상태 바로 그려진다', () => {
    render(<MyDashboard />)
    const d = useAppStore.getState().data
    const deploy = d.tasks.find((t) => t.title === 'CRM 시스템 배포')!
    const child = d.tasks.find((t) => t.parentTaskId === deploy.id && t.status !== 'DONE')!
    expect(screen.getByTestId(`parent-rail-${deploy.id}`)).toBeInTheDocument()
    expect(screen.getByTestId(`bar-drag-${child.id}`)).toBeInTheDocument()
  })
})

describe('일 뷰 실행 패널', () => {
  beforeEach(() => {
    resetSessionView()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  const toDayView = () => fireEvent.click(screen.getByRole('button', { name: '일' }))
  const target = () =>
    useAppStore.getState().data.tasks.find((x) => x.title === '운영 배포 및 점검')!

  it('일 뷰는 리스트+실행 패널 2분할이고 첫 TASK가 자동 선택된다', () => {
    render(<MyDashboard />)
    toDayView()
    expect(screen.getByTestId('task-detail-panel')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /운영 배포 및 점검/ }))
      .toHaveAttribute('aria-selected', 'true')
    // 계획용 카드(챙겨야 할 TASK)는 일 뷰에서 숨긴다 — 실행에 집중
    expect(screen.queryByText('챙겨야 할 TASK')).toBeNull()
    // 패널에 상세 정보(기간·예상 공수)가 보인다
    expect(screen.getByTestId('task-detail-panel').textContent).toContain('6.0h')
  })

  it('패널에서 체크리스트를 토글하면 저장된다', () => {
    render(<MyDashboard />)
    toDayView()
    fireEvent.click(screen.getByRole('checkbox', { name: '운영 반영' }))
    expect(target().checklist.find((c) => c.text === '운영 반영')!.done).toBe(true)
  })

  it('여러 날에 걸친 TASK의 패널 헤더에 하루 분량이 함께 보인다', () => {
    render(<MyDashboard />)
    toDayView()
    // 운영 배포 및 점검: 6h / 영업일 2일 → 일 3h
    expect(screen.getByTestId('task-detail-panel').textContent).toContain('일 3.0h')
    expect(target().title).toBe('운영 배포 및 점검')
  })

  it('주간 뷰에서 제목을 클릭하면 사이드에 실행 패널이 열린다', () => {
    render(<MyDashboard />)
    expect(screen.queryByTestId('task-detail-panel')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /운영 배포 및 점검/ }))
    expect(screen.getByTestId('task-detail-panel')).toBeInTheDocument()
    expect(screen.getByText('챙겨야 할 TASK')).toBeInTheDocument() // 주 뷰 카드는 유지
  })

  it('리스트의 TASK를 시간 슬롯에 드롭하면 분량 크기의 블록이 생긴다', () => {
    render(<MyDashboard />)
    toDayView()
    const id = target().id
    const item = screen.getByRole('option', { name: /운영 배포 및 점검/ })
    const dt = { setData: vi.fn(), getData: vi.fn(() => id), dropEffect: '' }
    fireEvent.dragStart(item, { dataTransfer: dt })
    const zone = screen.getByTestId('slot-09:00')
    fireEvent.dragOver(zone, { dataTransfer: dt })
    fireEvent.drop(zone, { dataTransfer: dt })
    expect(target().plannedStarts).toEqual({ '2026-12-09': '09:00' })
    const block = screen.getByTestId(`plan-block-${id}`)
    expect(block.textContent).toContain('09:00')
    expect(block.textContent).toContain('운영 배포 및 점검')
    expect(block.style.height).toBe('144px') // 6h/2일 = 일 3h × 48px
    // 배치되면 미배치 리스트에서 빠진다
    expect(screen.queryByRole('option', { name: /운영 배포 및 점검/ })).toBeNull()
  })

  it('블록을 다른 슬롯으로 옮기고, 배치 해제하면 리스트로 돌아온다', () => {
    useAppStore.getState().setPlannedStart(target().id, '2026-12-09', '09:00')
    render(<MyDashboard />)
    toDayView()
    const id = target().id
    const block = screen.getByTestId(`plan-block-${id}`)
    const dt = { setData: vi.fn(), getData: vi.fn(() => id), dropEffect: '' }
    fireEvent.dragStart(block, { dataTransfer: dt })
    fireEvent.drop(screen.getByTestId('slot-14:30'), { dataTransfer: dt })
    expect(target().plannedStarts).toEqual({ '2026-12-09': '14:30' })
    fireEvent.click(screen.getByRole('button', { name: '배치 해제' }))
    expect(target().plannedStarts).toBeUndefined()
    expect(screen.getByRole('option', { name: /운영 배포 및 점검/ })).toBeInTheDocument()
  })

  it('드래그 없이도 시간 선택으로 배치할 수 있다 (키보드·터치 대안)', () => {
    render(<MyDashboard />)
    toDayView()
    fireEvent.change(screen.getByLabelText('운영 배포 및 점검 시간 선택'), { target: { value: '10:30' } })
    expect(target().plannedStarts).toEqual({ '2026-12-09': '10:30' })
    expect(screen.getByTestId(`plan-block-${target().id}`)).toBeInTheDocument()
  })

  it('창(20시)을 넘는 블록은 잘리는 대신 클램프 + 넘침 표시가 붙는다', () => {
    useAppStore.getState().setPlannedStart(target().id, '2026-12-09', '18:00') // 일 3h → 21시까지
    render(<MyDashboard />)
    toDayView()
    const block = screen.getByTestId(`plan-block-${target().id}`)
    expect(parseInt(block.style.height)).toBeLessThanOrEqual(2 * 48) // 18~20시 안으로
    expect(block.textContent).toContain('20시 이후')
  })

  it('플래너 블록은 키보드로 선택(Enter)·해제(Delete)할 수 있다', () => {
    useAppStore.getState().setPlannedStart(target().id, '2026-12-09', '09:00')
    render(<MyDashboard />)
    toDayView()
    const block = screen.getByTestId(`plan-block-${target().id}`)
    expect(block).toHaveAttribute('role', 'button')
    expect(block).toHaveAttribute('tabindex', '0')
    fireEvent.keyDown(block, { key: 'Delete' })
    expect(target().plannedStarts).toBeUndefined()
  })

  it('일 뷰에도 미배정·지연 임박 요약과 주 뷰 이동 링크가 보인다', () => {
    const r = useAppStore.getState().createTask({
      title: '주인 없는 일', cycleType: 'SINGLE',
      startDate: '2026-12-07', endDate: '2026-12-11',
      estimatedHours: 2, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    render(<MyDashboard />)
    toDayView()
    expect(screen.getByText(/미배정 1건/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '주 뷰에서 보기' }))
    expect(screen.getByText('챙겨야 할 TASK')).toBeInTheDocument() // 주 뷰의 챙김 카드
  })

  it('상세 내용을 패널에서 팝업 없이 바로 수정한다', () => {
    render(<MyDashboard />)
    toDayView()
    fireEvent.click(screen.getByRole('button', { name: '상세 내용 작성' }))
    fireEvent.change(screen.getByLabelText('상세 내용'), { target: { value: '# 배포 절차' } })
    expect(target().description).toBe('# 배포 절차')
  })

  it('하위 TASK 패널에서 상위의 공통 상세를 보고 고칠 수 있다', () => {
    const d = useAppStore.getState().data
    const parent = d.tasks.find((t) => t.title === 'CRM 시스템 배포')!
    useAppStore.getState().updateTask(parent.id, { description: '공통 배경 설명' })
    render(<MyDashboard />)
    toDayView() // 자동 선택 = 운영 배포 및 점검 (CRM 배포의 하위)
    expect(screen.getByText('공통 배경 설명')).toBeInTheDocument() // 상위 상세가 보인다
    // 공통 상세를 작성 모드로 열어 수정하면 상위 TASK가 바뀐다
    fireEvent.click(screen.getByRole('button', { name: '공통 상세 작성' }))
    fireEvent.change(screen.getByLabelText('공통 상세'), { target: { value: '고친 공통 설명' } })
    expect(useAppStore.getState().data.tasks.find((t) => t.id === parent.id)!.description)
      .toBe('고친 공통 설명')
  })
})

describe('패널 인라인 저장 피드백 (2차 진단 H6)', () => {
  beforeEach(() => {
    resetSessionView()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('저장되면 ✓, 검증에 거부되면 오류가 패널에 보인다 (무음 실패 제거)', () => {
    render(<MyDashboard />)
    fireEvent.click(screen.getByRole('button', { name: '일' }))
    // 성공 경로
    fireEvent.click(screen.getByRole('button', { name: '상세 내용 작성' }))
    fireEvent.change(screen.getByLabelText('상세 내용'), { target: { value: '정상 저장' } })
    expect(screen.getByText('✓ 저장됨')).toBeInTheDocument()
    // 실패 경로: 공수 단위를 4h로 바꾸면 기존 6h TASK가 검증에 걸린다
    useAppStore.getState().updateSettings({ hourUnit: 4 })
    fireEvent.change(screen.getByLabelText('상세 내용'), { target: { value: '거부될 저장' } })
    expect(screen.getByRole('alert').textContent).toMatch(/단위/)
  })
})

describe('분량 합계 일관성 · 레일 범례 (2차 진단 H8·L22)', () => {
  beforeEach(() => {
    resetSessionView()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('완료 제외를 켜면 날짜 헤더의 분량 합계도 완료 TASK를 뺀다', () => {
    render(<MyDashboard />)
    // 배포 계획서 작성(DONE, 12-07~08, 4h → 일 2h)이 12-07 헤더에 반영돼 있다
    expect(screen.getAllByText('2h').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByLabelText('완료 제외'))
    expect(screen.queryByText('2h')).toBeNull()
  })

  it('헤더 합계 셀에 정의 툴팁이 있다', () => {
    render(<MyDashboard />)
    expect(screen.getAllByTitle(/내 TASK의 그 날 분량 합계/).length).toBeGreaterThan(0)
  })

  it('상위 레일이 있으면 농담 범례 한 줄이 보인다', () => {
    render(<MyDashboard />)
    expect(screen.getByText(/진한 칸일수록/)).toBeInTheDocument()
  })
})

describe('패널 Esc = 미리보기 복귀 (모달 아님)', () => {
  beforeEach(() => {
    resetSessionView()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('실행 패널의 작성 칸에서 Esc를 누르면 미리보기로 돌아간다', () => {
    render(<MyDashboard />)
    fireEvent.click(screen.getByRole('button', { name: '일' }))
    fireEvent.click(screen.getByRole('button', { name: '상세 내용 작성' }))
    fireEvent.change(screen.getByLabelText('상세 내용'), { target: { value: '내용' } })
    fireEvent.keyDown(screen.getByLabelText('상세 내용'), { key: 'Escape' })
    expect(screen.queryByLabelText('상세 내용')).toBeNull() // 미리보기 복귀
  })
})

describe('분할 영역 너비 조절', () => {
  beforeEach(() => {
    resetSessionView()
    localStorage.clear()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => { vi.useRealTimers(); cleanup() })

  it('주 뷰: 분할선을 왼쪽으로 끌면 실행 패널이 넓어지고, 폭이 기억된다', () => {
    render(<MyDashboard />)
    const handle = screen.getByRole('separator', { name: '실행 패널 너비 조절' })
    fireEvent.pointerDown(handle, { clientX: 500 })
    fireEvent.pointerMove(window, { clientX: 440 }) // 왼쪽으로 60px
    fireEvent.pointerUp(window)
    expect(handle.parentElement!.style.getPropertyValue('--panel-w')).toBe('420px') // 기본 360 + 60
    expect(localStorage.getItem('ai-task-manager.split.panel')).toBe('420')
  })

  it('주 뷰: 너무 좁아지지 않게 최소 폭을 지킨다', () => {
    render(<MyDashboard />)
    const handle = screen.getByRole('separator', { name: '실행 패널 너비 조절' })
    fireEvent.pointerDown(handle, { clientX: 500 })
    fireEvent.pointerMove(window, { clientX: 2000 }) // 오른쪽 끝까지 — 패널 최소화 시도
    fireEvent.pointerUp(window)
    expect(handle.parentElement!.style.getPropertyValue('--panel-w')).toBe('280px')
  })

  it('일 뷰: 목록과 실행 영역 사이 분할선을 끌면 목록 폭이 바뀐다', () => {
    render(<MyDashboard />)
    fireEvent.click(screen.getByRole('button', { name: '일' }))
    const handle = screen.getByRole('separator', { name: '오늘의 TASK 목록 너비 조절' })
    fireEvent.pointerDown(handle, { clientX: 300 })
    fireEvent.pointerMove(window, { clientX: 380 }) // 오른쪽으로 80px → 목록이 넓어진다
    fireEvent.pointerUp(window)
    expect(handle.parentElement!.style.getPropertyValue('--list-w')).toBe('380px') // 기본 300 + 80
    expect(localStorage.getItem('ai-task-manager.split.day-list')).toBe('380')
  })

  it('기억된 폭으로 다시 열린다', () => {
    localStorage.setItem('ai-task-manager.split.panel', '500')
    render(<MyDashboard />)
    const handle = screen.getByRole('separator', { name: '실행 패널 너비 조절' })
    expect(handle.parentElement!.style.getPropertyValue('--panel-w')).toBe('500px')
  })
})

describe('챙겨야 할 TASK 카드', () => {
  function login(name: string) {
    const d = useAppStore.getState().data
    const m = d.members.find((x) => x.name === name)!
    useAppStore.setState({
      data: { ...d, loggedInMemberId: m.id, currentMemberId: m.id, currentPartId: m.partId },
    })
    return m
  }
  beforeEach(() => {
    resetSessionView()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => { vi.useRealTimers(); cleanup() })

  it('곧 시작할 예정 TASK가 미리 준비 섹션에 뜨고, 클릭하면 실행 패널이 열린다', () => {
    login('박대리')
    const choi = useAppStore.getState().data.members.find((m) => m.name === '최사원')!
    const r = useAppStore.getState().createTask({
      title: '분기 결산 준비', cycleType: 'SINGLE', assigneeId: choi.id,
      startDate: '2026-12-14', endDate: '2026-12-16',
      estimatedHours: 4, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    render(<MyDashboard />)
    expect(screen.getByText('미리 준비')).toBeInTheDocument()
    expect(screen.getByText('시작 D-5')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /분기 결산 준비/ }))
    expect(screen.getByTestId('task-detail-panel').textContent).toContain('분기 결산 준비')
  })

  it('섹션당 5건을 넘으면 더보기로 접힌다', () => {
    login('박대리')
    for (let i = 1; i <= 7; i++) {
      const r = useAppStore.getState().createTask({
        title: `준비${i}`, cycleType: 'SINGLE',
        startDate: '2026-12-14', endDate: '2026-12-15',
        estimatedHours: 1, progress: 0, checklist: [],
      })
      if (!r.ok) throw new Error(r.error)
    }
    render(<MyDashboard />)
    const more = screen.getByRole('button', { name: /건 더보기/ })
    expect(screen.queryByText('준비7')).toBeNull() // 접힌 상태
    fireEvent.click(more)
    expect(screen.getByText('준비7')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '접기' })).toBeInTheDocument()
  })

  it('둘 다 비어 있으면 카드가 한 줄 안내로 축소된다', () => {
    login('박대리')
    const d = useAppStore.getState().data
    // 모든 TASK 완료 처리 → 챙길 것 없음
    useAppStore.setState({
      data: { ...d, tasks: d.tasks.map((t) => ({ ...t, status: 'DONE' as const, progress: 100 })) },
    })
    render(<MyDashboard />)
    expect(screen.getByText('챙겨야 할 TASK')).toBeInTheDocument()
    expect(screen.getByText(/지금 챙길 TASK가 없습니다/)).toBeInTheDocument()
  })
})

describe('패널 상위 TASK 표시', () => {
  beforeEach(() => {
    resetSessionView()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => { vi.useRealTimers(); cleanup() })

  it('하위 TASK 패널 헤더에 상위 TASK가 보이고, 클릭하면 상위로 이동한다', () => {
    render(<MyDashboard />)
    fireEvent.click(screen.getByRole('button', { name: '일' })) // 자동 선택 = 운영 배포 및 점검 (CRM 배포의 하위)
    const crumb = screen.getByRole('button', { name: '상위 TASK로 이동: CRM 시스템 배포' })
    expect(crumb).toBeInTheDocument()
    fireEvent.click(crumb)
    // 상위가 패널에 열린다 — 하위 목록이 보인다
    expect(screen.getByTestId('task-detail-panel').textContent).toContain('하위 TASK')
  })
})

describe('타임라인 색상 범례', () => {
  beforeEach(() => {
    resetSessionView()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => { vi.useRealTimers(); cleanup() })

  it('바 색의 의미(예정·진행 중·지연 위험·완료·진행률)를 화면에 설명한다', () => {
    render(<MyDashboard />)
    const legend = screen.getByTestId('bar-legend')
    for (const label of ['예정', '진행 중', '지연 위험', '완료']) {
      expect(legend.textContent).toContain(label)
    }
    expect(legend.textContent).toContain('진행률')
  })
})

describe('시간대 플래너 현재 시간 표시', () => {
  beforeEach(() => {
    resetSessionView()
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => { vi.useRealTimers(); cleanup() })

  it('오늘 일 뷰에는 현재 시각 위치에 빨간 선이 그려진다', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-09T10:30:00'))
    render(<MyDashboard />)
    fireEvent.click(screen.getByRole('button', { name: '일' }))
    const line = screen.getByTestId('now-line')
    expect(line.style.top).toBe('120px') // (10.5h − 8h) × 48px
  })

  it('플래너 시간 범위(08~20시) 밖에서는 선을 그리지 않는다', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-12-09T21:30:00'))
    render(<MyDashboard />)
    fireEvent.click(screen.getByRole('button', { name: '일' }))
    expect(screen.queryByTestId('now-line')).toBeNull()
  })
})
