import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { useState } from 'react'
import { weekDatesOf, weekendAdjustedAnchor } from '../domain/dates'
import { todayISO } from './format'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { makeSeed } from '../data/seed'
import { useAppStore } from '../store/useAppStore'
import { CompleteDialog, TaskModal } from './TaskModal'

describe('TaskModal', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('대상 전환 시 리마운트하여 폼 필드를 초기화', () => {
    const store = useAppStore.getState()
    const crm = store.data.tasks.find((t) => t.title === 'CRM 시스템 배포')!

    const { rerender } = render(
      <TaskModal
        state={{ mode: 'edit', taskId: crm.id }}
        onClose={() => {}}
        onSwitch={() => {}}
      />,
    )

    // 편집 모드: CRM 시스템 배포의 제목이 보여야 함
    expect(screen.getByDisplayValue('CRM 시스템 배포')).toBeInTheDocument()

    // 생성 모드로 전환: 제목이 비워져야 함
    rerender(
      <TaskModal
        state={{ mode: 'create' }}
        onClose={() => {}}
        onSwitch={() => {}}
      />,
    )

    expect(screen.queryByDisplayValue('CRM 시스템 배포')).not.toBeInTheDocument()
    // 새로운 input들이 비워져 있는지 확인
    const inputs = screen.getAllByDisplayValue('')
    expect(inputs.length).toBeGreaterThan(0)
  })

  it('하위 TASK는 상위 TASK의 주기를 상종', () => {
    const store = useAppStore.getState()

    // Step 1: 상위 TASK 생성 (WEEKLY cycle)
    const r = store.createTask({
      title: '주간 상위',
      description: '',
      prerequisites: '',
      cycleType: 'WEEKLY',
      assigneeId: '',
      startDate: '2026-12-07',
      endDate: '2026-12-11',
      estimatedHours: 1,
      progress: 0,
      checklist: [],
    })
    expect(r.ok).toBe(true)

    // Step 2: 하위 TASK 생성 모달 렌더
    const freshState = useAppStore.getState()
    const parentTaskId = freshState.data.tasks.find((t) => t.title === '주간 상위')!.id

    render(
      <TaskModal
        state={{ mode: 'create', parentTaskId }}
        onClose={() => {}}
        onSwitch={() => {}}
      />,
    )

    // Step 3: 제목 입력
    const titleInput = screen.getByLabelText(/^제목/) as HTMLInputElement
    fireEvent.change(titleInput, { target: { value: '하위 작업' } })
    expect(titleInput.value).toBe('하위 작업')

    // Step 4: 담당자 선택 (필수)
    const member = freshState.data.members.find(
      (m) => m.partId === freshState.data.currentPartId,
    )
    expect(member).toBeDefined()

    const assigneeSelect = screen.getByLabelText(/담당자.*필수/) as HTMLSelectElement
    fireEvent.change(assigneeSelect, { target: { value: member!.id } })
    expect(assigneeSelect.value).toBe(member!.id)

    // 날짜 기본값(실제 오늘)이 주말로 떨어져 영업일 0일 경고가 끼어드는 것을 막기 위해
    // 평일 구간을 명시적으로 지정 (스펙 엣지 #2 경고와 무관한 테스트)
    fireEvent.change(screen.getByLabelText(/시작일/), { target: { value: '2026-12-07' } })
    fireEvent.change(screen.getByLabelText(/마감일/), { target: { value: '2026-12-11' } })

    // Step 5: 저장 버튼 클릭
    const saveButton = screen.getByText('저장')
    fireEvent.click(saveButton)

    // Step 6: 생성된 하위 TASK 검증
    const updatedState = useAppStore.getState()
    const child = updatedState.data.tasks.find((t) => t.parentTaskId === parentTaskId)
    expect(child).toBeDefined()
    expect(child!.cycleType).toBe('WEEKLY')
    expect(child!.title).toBe('하위 작업')
  })

  it('기간 내 영업일 0일(토~일)이면 저장 시 경고하고, 취소하면 저장되지 않는다 (스펙 엣지 #2)', () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    render(
      <TaskModal
        state={{ mode: 'create' }}
        onClose={() => {}}
        onSwitch={() => {}}
      />,
    )

    const titleInput = screen.getByLabelText(/^제목/) as HTMLInputElement
    fireEvent.change(titleInput, { target: { value: '주말 작업' } })

    const startInput = screen.getByLabelText(/시작일/) as HTMLInputElement
    const endInput = screen.getByLabelText(/마감일/) as HTMLInputElement
    fireEvent.change(startInput, { target: { value: '2026-12-12' } }) // 토
    fireEvent.change(endInput, { target: { value: '2026-12-13' } }) // 일

    const before = useAppStore.getState().data.tasks.length

    const saveButton = screen.getByText('저장')
    fireEvent.click(saveButton)

    expect(confirmSpy).toHaveBeenCalled()
    expect(useAppStore.getState().data.tasks.length).toBe(before)

    confirmSpy.mockReturnValue(true)
    fireEvent.click(saveButton)

    expect(useAppStore.getState().data.tasks.length).toBe(before + 1)
  })
})

function Harness({ initial }: { initial: Parameters<typeof TaskModal>[0]['state'] }) {
  const [state, setState] = useState<Parameters<typeof TaskModal>[0]['state'] | null>(initial)
  if (!state) return <p>닫힘</p>
  return <TaskModal state={state} onClose={() => setState(null)} onSwitch={setState} />
}

function loginAs(name: string) {
  const d = useAppStore.getState().data
  const m = d.members.find((x) => x.name === name)!
  useAppStore.setState({
    data: { ...d, loggedInMemberId: m.id, currentMemberId: m.id, currentPartId: m.partId },
  })
  return m
}

describe('TaskModal 편의성', () => {
  beforeEach(() => {
    // 시드 기준일로 시계 고정 — 기본 날짜(오늘)가 테스트 입력값과 겹치는 날짜 민감성 제거
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00'))
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('새 TASK의 담당자는 로그인한 나로 기본 선택된다 (칩)', () => {
    loginAs('최사원')
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    expect(screen.getByRole('checkbox', { name: '최사원' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '박대리' })).not.toBeChecked()
  })

  it('하위 TASK의 담당자는 부모 담당자로 기본 설정된다', () => {
    loginAs('최사원')
    const parent = useAppStore.getState().data.tasks.find((t) => t.title === 'CRM 시스템 배포')!
    render(<TaskModal state={{ mode: 'create', parentTaskId: parent.id }} onClose={() => {}} onSwitch={() => {}} />)
    expect(screen.getByLabelText(/담당자/)).toHaveValue(parent.assigneeId)
  })

  it('시작일을 마감일보다 뒤로 바꾸면 마감일이 따라온다', () => {
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText(/마감일/), { target: { value: '2026-12-10' } })
    fireEvent.change(screen.getByLabelText(/시작일/), { target: { value: '2026-12-15' } })
    expect(screen.getByLabelText(/마감일/)).toHaveValue('2026-12-15')
  })

  it('제목 입력에 자동 포커스된다', () => {
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    expect(screen.getByLabelText(/^제목/)).toHaveFocus()
  })

  it('Esc로 닫고 Ctrl+Enter로 저장한다', () => {
    loginAs('최사원')
    const before = useAppStore.getState().data.tasks.length
    render(<Harness initial={{ mode: 'create' }} />)
    fireEvent.change(screen.getByLabelText(/^제목/), { target: { value: '단축키 작업' } })
    // 실행일이 주말이면 영업일 0일 confirm이 끼어들므로 평일로 고정
    fireEvent.change(screen.getByLabelText(/시작일/), { target: { value: '2026-12-07' } })
    fireEvent.change(screen.getByLabelText(/마감일/), { target: { value: '2026-12-11' } })
    fireEvent.keyDown(screen.getByLabelText(/^제목/), { key: 'Enter', ctrlKey: true })
    expect(useAppStore.getState().data.tasks.length).toBe(before + 1)
    // 저장되면 닫힘
    expect(screen.getByText('닫힘')).toBeInTheDocument()
  })

  it('Esc를 누르면 저장 없이 닫힌다', () => {
    const before = useAppStore.getState().data.tasks.length
    render(<Harness initial={{ mode: 'create' }} />)
    fireEvent.keyDown(screen.getByLabelText(/^제목/), { key: 'Escape' })
    expect(screen.getByText('닫힘')).toBeInTheDocument()
    expect(useAppStore.getState().data.tasks.length).toBe(before)
  })

  it('공수 스테퍼는 0.5 단위로 오르내리고 최소값을 지킨다', () => {
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    const input = screen.getByLabelText(/예상 공수/)
    fireEvent.click(screen.getByLabelText('공수 증가'))
    expect(input).toHaveValue(1.5)
    fireEvent.click(screen.getByLabelText('공수 감소'))
    fireEvent.click(screen.getByLabelText('공수 감소'))
    expect(input).toHaveValue(0.5)
    fireEvent.click(screen.getByLabelText('공수 감소'))
    expect(input).toHaveValue(0.5)
  })

  it('기간 프리셋: 이번 주를 누르면 월~금으로 설정된다', () => {
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.click(screen.getByText('이번 주'))
    const week = weekDatesOf(weekendAdjustedAnchor(todayISO()))
    expect(screen.getByLabelText(/시작일/)).toHaveValue(week[0])
    expect(screen.getByLabelText(/마감일/)).toHaveValue(week[4])
  })

  it('복제: 편집 중 TASK를 사본으로 새로 만든다', () => {
    loginAs('최사원')
    const src = useAppStore.getState().data.tasks.find((t) => t.title === '긴급 보안 패치 적용')!
    render(<Harness initial={{ mode: 'edit', taskId: src.id }} />)
    fireEvent.click(screen.getByText('복제'))
    expect(screen.getByLabelText(/^제목/)).toHaveValue('긴급 보안 패치 적용 (사본)')
    fireEvent.click(screen.getByText('저장'))
    const copy = useAppStore.getState().data.tasks.find((t) => t.title === '긴급 보안 패치 적용 (사본)')
    expect(copy).toBeDefined()
    expect(copy!.status).toBe('TODO')
    expect(copy!.id).not.toBe(src.id)
  })

  it('복제: 미배정 TASK의 사본은 미배정으로 남는다', () => {
    loginAs('최사원')
    const r = useAppStore.getState().createTask({
      title: '미배정 원본', cycleType: 'SINGLE',
      startDate: '2026-12-07', endDate: '2026-12-11',
      estimatedHours: 1, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    // 담당자를 비운다
    useAppStore.getState().updateTask(r.id, { assigneeId: undefined })
    render(<Harness initial={{ mode: 'edit', taskId: r.id }} />)
    fireEvent.click(screen.getByText('복제'))
    // 미배정 원본의 사본: 어떤 담당자 칩도 선택되어 있지 않아야 함
    screen.getAllByRole('checkbox').forEach((cb) => expect(cb).not.toBeChecked())
  })

  it('템플릿에서 불러오기로 폼이 채워진다', () => {
    loginAs('최사원')
    const tpl = useAppStore.getState().data.templates.find((t) => t.title === 'BI/DW 데이터 추출')!
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText('템플릿에서 불러오기'), { target: { value: tpl.id } })
    expect(screen.getByLabelText(/^제목/)).toHaveValue('BI/DW 데이터 추출')
    expect(screen.getByLabelText(/예상 공수/)).toHaveValue(4)
    expect(screen.getByText('추출 쿼리 실행')).toBeInTheDocument()
  })
})

describe('주말 기본값 보정', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-05T10:00:00')) // 토요일
    useAppStore.setState({ data: makeSeed('2026-12-07'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('주말에는 새 TASK 기본 날짜가 다음 영업일이다', () => {
    loginAs('최사원')
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    expect(screen.getByLabelText(/시작일/)).toHaveValue('2026-12-07')
    expect(screen.getByLabelText(/마감일/)).toHaveValue('2026-12-07')
  })

  it('주말 기본값 그대로 저장해도 영업일 0일 confirm이 뜨지 않는다', () => {
    loginAs('최사원')
    const confirmSpy = vi.spyOn(window, 'confirm')
    const before = useAppStore.getState().data.tasks.length
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^제목/), { target: { value: '주말 등록' } })
    fireEvent.click(screen.getByText('저장'))
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(useAppStore.getState().data.tasks.length).toBe(before + 1)
  })

  it('주말의 이번 주 프리셋은 다가오는 주(월~금)로 설정된다', () => {
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.click(screen.getByText('이번 주'))
    expect(screen.getByLabelText(/시작일/)).toHaveValue('2026-12-07')
    expect(screen.getByLabelText(/마감일/)).toHaveValue('2026-12-11')
  })
})

describe('onSaved 콜백', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('저장 성공 시 생성된 TASK id로 호출된다', () => {
    const onSaved = vi.fn()
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} onSaved={onSaved} />)
    fireEvent.change(screen.getByLabelText(/^제목/), { target: { value: '콜백 작업' } })
    fireEvent.change(screen.getByLabelText(/시작일/), { target: { value: '2026-12-07' } })
    fireEvent.change(screen.getByLabelText(/마감일/), { target: { value: '2026-12-07' } })
    fireEvent.click(screen.getByText('저장'))
    const created = useAppStore.getState().data.tasks.find((t) => t.title === '콜백 작업')!
    expect(onSaved).toHaveBeenCalledWith(created.id)
  })
})

describe('공동 담당 분할 저장', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('담당자 칩에서 2명을 선택하고 저장하면 상위+하위로 분할된다', () => {
    loginAs('박대리')
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^제목/), { target: { value: '협업 작업' } })
    fireEvent.change(screen.getByLabelText('시작일'), { target: { value: '2026-12-07' } })
    fireEvent.change(screen.getByLabelText('마감일'), { target: { value: '2026-12-11' } })
    fireEvent.change(screen.getByLabelText(/예상 공수/), { target: { value: '3' } })
    fireEvent.click(screen.getByRole('checkbox', { name: '최사원' })) // 박대리는 기본 선택
    fireEvent.click(screen.getByText('저장'))
    const d = useAppStore.getState().data
    const parent = d.tasks.find((t) => t.title === '협업 작업' && !t.parentTaskId)
    expect(parent).toBeDefined()
    const children = d.tasks.filter((t) => t.parentTaskId === parent!.id)
    expect(children).toHaveLength(2)
    expect(children.map((c) => c.estimatedHours)).toEqual([1.5, 1.5])
  })
})

describe('구간 나누기 UI', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('구간 수를 고르고 나누면 하위 구간이 생기고 모달이 상위 뷰로 바뀐다', () => {
    loginAs('박대리')
    const r = useAppStore.getState().createTask({
      title: '장기 작업', cycleType: 'SINGLE',
      startDate: '2026-12-07', endDate: '2026-12-18',
      estimatedHours: 6, progress: 0, checklist: [],
    })
    if (!r.ok) throw new Error(r.error)
    render(<TaskModal state={{ mode: 'edit', taskId: r.id }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText(/구간 수/), { target: { value: '3' } })
    fireEvent.click(screen.getByText('구간 나누기'))
    const children = useAppStore.getState().data.tasks.filter((t) => t.parentTaskId === r.id)
    expect(children).toHaveLength(3)
    expect(screen.getByText('하위 TASK (3)')).toBeInTheDocument()
  })
})

describe('상위+하위 일괄 등록', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })

  it('하위 행을 추가하면 상위 일정 입력이 사라지고, 저장 시 상위+하위가 한 번에 생성된다', () => {
    loginAs('박대리')
    const choi = useAppStore.getState().data.members.find((m) => m.name === '최사원')!
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^제목/), { target: { value: '묶음 프로젝트' } })
    fireEvent.click(screen.getByText('+ 하위 행 추가'))
    fireEvent.click(screen.getByText('+ 하위 행 추가'))
    // 상위의 일정·공수 입력은 숨고 안내가 보인다
    expect(screen.queryByLabelText('시작일')).toBeNull()
    expect(screen.getByText(/하위에서 자동 계산/)).toBeInTheDocument()
    // 하위 행 입력
    fireEvent.change(screen.getByLabelText('하위 1 제목'), { target: { value: '설계' } })
    fireEvent.change(screen.getByLabelText('하위 1 시작일'), { target: { value: '2026-12-07' } })
    fireEvent.change(screen.getByLabelText('하위 1 마감일'), { target: { value: '2026-12-09' } })
    fireEvent.change(screen.getByLabelText('하위 1 공수'), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText('하위 2 제목'), { target: { value: '구현' } })
    // 하위 2행: 기본 담당(나) 해제하고 최사원 선택
    const park2 = useAppStore.getState().data.members.find((m) => m.name === '박대리')!
    fireEvent.click(screen.getByLabelText(`하위 2 담당자 ${park2.name}`))
    fireEvent.click(screen.getByLabelText(`하위 2 담당자 ${choi.name}`))
    fireEvent.change(screen.getByLabelText('하위 2 시작일'), { target: { value: '2026-12-10' } })
    fireEvent.change(screen.getByLabelText('하위 2 마감일'), { target: { value: '2026-12-11' } })
    fireEvent.change(screen.getByLabelText('하위 2 공수'), { target: { value: '6' } })
    fireEvent.click(screen.getByText('저장'))
    const d = useAppStore.getState().data
    const parent = d.tasks.find((t) => t.title === '묶음 프로젝트' && !t.parentTaskId)
    expect(parent).toBeDefined()
    const children = d.tasks.filter((t) => t.parentTaskId === parent!.id)
    expect(children.map((c) => c.title)).toEqual(['설계', '구현'])
    expect(children[1].assigneeId).toBe(choi.id)
    expect(children[0].assigneeId).toBeDefined() // 기본값: 나(박대리)
  })

  it('하위 행 제목이 비면 에러가 표시되고 아무것도 생성되지 않는다', () => {
    loginAs('박대리')
    const before = useAppStore.getState().data.tasks.length
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^제목/), { target: { value: '묶음' } })
    fireEvent.click(screen.getByText('+ 하위 행 추가'))
    fireEvent.click(screen.getByText('저장'))
    expect(screen.getByText(/하위 1행/)).toBeInTheDocument()
    expect(useAppStore.getState().data.tasks.length).toBe(before)
  })
})

describe('TaskModal 반복 설정·구분 기준 속성', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => cleanup())

  it('구분 기준 속성은 제목 입력보다 먼저 나온다', () => {
    useAppStore.getState().saveCustomField({
      name: '업무구분', isHeader: true, options: [{ label: '운영' }, { label: '개발' }],
    })
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    const headerSelect = screen.getByLabelText('업무구분 (구분 기준)')
    const titleInput = screen.getByLabelText('제목')
    expect(
      headerSelect.compareDocumentPosition(titleInput) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('주별 + 반복(다음 3회) 저장 시 TASK 3개가 생성된다', () => {
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '주간 점검' } })
    fireEvent.change(screen.getByLabelText('업무 주기'), { target: { value: 'WEEKLY' } })
    fireEvent.click(screen.getByLabelText(/반복 설정/))
    // 종료: 다음 3회
    const radios = screen.getAllByRole('radio')
    fireEvent.click(radios[2])
    fireEvent.change(screen.getByLabelText('반복 횟수'), { target: { value: '3' } })
    expect(screen.getByText(/총/).textContent).toContain('3개')
    fireEvent.click(screen.getByText('저장'))
    const made = useAppStore.getState().data.tasks.filter((t) => t.title === '주간 점검')
    expect(made).toHaveLength(3)
    expect(new Set(made.map((t) => t.seriesId)).size).toBe(1)
  })

  it('하위 구성·멀티 담당 선택 시 반복 설정은 숨거나 꺼진다', () => {
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText('업무 주기'), { target: { value: 'WEEKLY' } })
    expect(screen.getByLabelText(/반복 설정/)).toBeInTheDocument()
    fireEvent.click(screen.getByText('+ 하위 행 추가'))
    expect(screen.queryByLabelText(/반복 설정/)).not.toBeInTheDocument()
  })
})

describe('TaskModal 반복 시리즈 삭제', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => cleanup())

  function makeSeries() {
    useAppStore.getState().createRecurringTasks(
      {
        title: '반복 점검', cycleType: 'WEEKLY',
        startDate: '2026-12-07', endDate: '2026-12-07',
        estimatedHours: 1, progress: 0, checklist: [],
      },
      { interval: 1, end: { type: 'COUNT', count: 3 } },
    )
    return useAppStore.getState().data.tasks
      .filter((t) => t.title === '반복 점검')
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
  }

  it('시리즈 TASK 삭제 시 범위 선택 패널이 뜨고, 전체 삭제가 동작한다', () => {
    const made = makeSeries()
    const confirmSpy = vi.spyOn(window, 'confirm')
    render(<TaskModal state={{ mode: 'edit', taskId: made[0].id }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.click(screen.getByText('삭제'))
    expect(confirmSpy).not.toHaveBeenCalled() // confirm 대신 패널
    expect(screen.getByText('반복 일정 삭제')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('모든 반복 TASK'))
    fireEvent.click(screen.getByText('선택 범위 삭제'))
    expect(useAppStore.getState().data.tasks.filter((t) => t.title === '반복 점검')).toHaveLength(0)
  })

  it('마지막 회차 편집 시 반복 종료 안내가 보인다', () => {
    const made = makeSeries()
    render(<TaskModal state={{ mode: 'edit', taskId: made[2].id }} onClose={() => {}} onSwitch={() => {}} />)
    expect(screen.getByText(/마지막 회차/)).toBeInTheDocument()
    expect(screen.getByText(/3회 반복의 마지막 회차/)).toBeInTheDocument()
    cleanup()
    // 중간 회차에는 안내가 없다
    render(<TaskModal state={{ mode: 'edit', taskId: made[1].id }} onClose={() => {}} onSwitch={() => {}} />)
    expect(screen.queryByText(/마지막 회차/)).not.toBeInTheDocument()
  })
})

describe('하위 행 체크리스트 · 템플릿 연동', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
    const d = useAppStore.getState().data
    const leader = d.members.find((m) => m.name === '김파트장')!
    useAppStore.setState({
      data: { ...d, loggedInMemberId: leader.id, currentMemberId: leader.id, currentPartId: leader.partId },
    })
  })
  afterEach(() => cleanup())

  it('하위 행 체크 항목을 엔터로 여러 개 추가할 수 있다 (저장은 되지 않음)', () => {
    const onClose = vi.fn()
    render(<TaskModal state={{ mode: 'create' }} onClose={onClose} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '묶음' } })
    fireEvent.click(screen.getByText('+ 하위 행 추가'))

    const input = screen.getByLabelText('하위 1 체크 항목 추가')
    fireEvent.change(input, { target: { value: '1단계' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.change(input, { target: { value: '2단계' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(screen.getByText('1단계')).toBeInTheDocument()
    expect(screen.getByText('2단계')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled() // 엔터가 폼 저장으로 번지지 않는다
    expect((input as HTMLInputElement).value).toBe('')
  })

  it('하위 행 체크리스트가 생성된 하위 TASK로 넘어간다', () => {
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText('제목'), { target: { value: '체크 묶음' } })
    fireEvent.click(screen.getByText('+ 하위 행 추가'))
    fireEvent.change(screen.getByLabelText('하위 1 제목'), { target: { value: '수집' } })
    const input = screen.getByLabelText('하위 1 체크 항목 추가')
    fireEvent.change(input, { target: { value: '원장 확인' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.click(screen.getByText('저장'))

    const child = useAppStore.getState().data.tasks.find((t) => t.title === '수집')!
    expect(child.checklist.map((c) => c.text)).toEqual(['원장 확인'])
  })

  it('하위가 있는 템플릿을 불러오면 하위 행까지 채워진다', () => {
    const store = useAppStore.getState()
    store.saveTemplate({
      cycleType: 'MONTHLY', title: '월간 정산', estimatedHours: 5,
      checklist: [],
      children: [
        { title: '자료 수집', estimatedHours: 2, checklist: [{ text: '원장 확인' }] },
        { title: '보고서 작성', estimatedHours: 3, checklist: [] },
      ],
    })
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    const tpl = useAppStore.getState().data.templates.find((t) => t.title === '월간 정산')!
    fireEvent.change(screen.getByLabelText(/템플릿/), { target: { value: tpl.id } })

    expect(screen.getByDisplayValue('월간 정산')).toBeInTheDocument()
    expect((screen.getByLabelText('하위 1 제목') as HTMLInputElement).value).toBe('자료 수집')
    expect((screen.getByLabelText('하위 2 제목') as HTMLInputElement).value).toBe('보고서 작성')
    expect(screen.getByText('원장 확인')).toBeInTheDocument()
  })

  it('완료된 TASK 편집 화면에 템플릿 등록이 나오고, 누르면 템플릿이 생긴다', () => {
    const store = useAppStore.getState()
    const r = store.createTask({
      title: '주간 점검', cycleType: 'WEEKLY',
      startDate: '2026-12-07', endDate: '2026-12-11',
      estimatedHours: 2, progress: 0, checklist: [],
      assigneeId: useAppStore.getState().data.loggedInMemberId,
    })
    const id = r.ok ? r.id : ''
    useAppStore.getState().completeTask(id, 2)

    render(<TaskModal state={{ mode: 'edit', taskId: id }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.click(screen.getByText('템플릿으로 등록'))
    expect(screen.getByText(/템플릿으로 등록했습니다 \(v1\)/)).toBeInTheDocument()
    expect(useAppStore.getState().data.templates.some((t) => t.title === '주간 점검')).toBe(true)
  })
})

describe('CompleteDialog 템플릿 저장 안내', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
    const d = useAppStore.getState().data
    const leader = d.members.find((m) => m.name === '김파트장')!
    useAppStore.setState({
      data: { ...d, loggedInMemberId: leader.id, currentMemberId: leader.id, currentPartId: leader.partId },
    })
  })
  afterEach(() => cleanup())

  it('주기 업무를 완료하면 템플릿 저장을 묻고, 저장하면 템플릿이 생긴다', () => {
    const store = useAppStore.getState()
    const r = store.createTask({
      title: '월간 결산', cycleType: 'MONTHLY',
      startDate: '2026-12-07', endDate: '2026-12-11',
      estimatedHours: 4, progress: 0, checklist: [],
      assigneeId: store.data.loggedInMemberId,
    })
    const id = r.ok ? r.id : ''
    const onClose = vi.fn()
    render(<CompleteDialog taskId={id} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: '완료 처리' }))

    expect(screen.getByText('업무 프로세스 템플릿에 저장')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('템플릿으로 저장'))
    expect(useAppStore.getState().data.templates.some((t) => t.title === '월간 결산')).toBe(true)
    expect(onClose).toHaveBeenCalled()
  })

  it('단일 업무는 완료 후 템플릿을 묻지 않는다', () => {
    const store = useAppStore.getState()
    const r = store.createTask({
      title: '일회성 작업', cycleType: 'SINGLE',
      startDate: '2026-12-07', endDate: '2026-12-11',
      estimatedHours: 1, progress: 0, checklist: [],
      assigneeId: store.data.loggedInMemberId,
    })
    const id = r.ok ? r.id : ''
    const onClose = vi.fn()
    render(<CompleteDialog taskId={id} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: '완료 처리' }))
    expect(onClose).toHaveBeenCalled()
    expect(screen.queryByText('업무 프로세스 템플릿에 저장')).toBeNull()
  })
})

describe('상세 내용 마크다운', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => cleanup())

  it('기존 TASK를 열면 상세 내용이 서식(미리보기)으로 보이고, 작성 탭에서 원문을 수정한다', () => {
    const store = useAppStore.getState()
    const crm = store.data.tasks.find((t) => t.title === 'CRM 시스템 배포')!
    store.updateTask(crm.id, { description: '# 배포 개요\n- **운영** 반영' })
    render(<TaskModal state={{ mode: 'edit', taskId: crm.id }} onClose={() => {}} onSwitch={() => {}} />)
    expect(screen.getByRole('heading', { name: '배포 개요' })).toBeInTheDocument()
    expect(screen.getByText('운영').tagName).toBe('STRONG')
    fireEvent.click(screen.getByRole('button', { name: '상세 내용 작성' }))
    expect(screen.getByLabelText('상세 내용')).toHaveValue('# 배포 개요\n- **운영** 반영')
  })

  it('새 TASK는 작성 탭이 기본이고, 미리보기 탭에서 서식을 확인한다', () => {
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText('상세 내용'), { target: { value: '**중요** 내용' } })
    fireEvent.click(screen.getByRole('button', { name: '상세 내용 미리보기' }))
    expect(screen.getByText('중요').tagName).toBe('STRONG')
    expect(screen.getByText('내용')).toBeInTheDocument()
  })

  it('필요 사항도 마크다운 — 기존 TASK는 미리보기 기본, 작성 탭에서 원문 수정', () => {
    const store = useAppStore.getState()
    const crm = store.data.tasks.find((t) => t.title === 'CRM 시스템 배포')!
    store.updateTask(crm.id, { prerequisites: '- [ ] DW 접근 권한\n\n**사전** 협의 필요' })
    render(<TaskModal state={{ mode: 'edit', taskId: crm.id }} onClose={() => {}} onSwitch={() => {}} />)
    expect(screen.getByText('사전').tagName).toBe('STRONG')
    expect(screen.getByText('DW 접근 권한').closest('li')!.textContent).toContain('☐')
    fireEvent.click(screen.getByRole('button', { name: '필요 사항 작성' }))
    expect(screen.getByLabelText('필요 사항')).toHaveValue('- [ ] DW 접근 권한\n\n**사전** 협의 필요')
  })

  it('새 TASK의 필요 사항은 작성 탭이 기본이고 미리보기로 서식을 확인한다', () => {
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    fireEvent.change(screen.getByLabelText('필요 사항'), { target: { value: '> 보안팀 승인' } })
    fireEvent.click(screen.getByRole('button', { name: '필요 사항 미리보기' }))
    expect(screen.getByText('보안팀 승인').closest('blockquote')).not.toBeNull()
  })
})


describe('TASK 수정 팝업 필드 순서', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => cleanup())

  it('필요 사항이 상세 내용보다 먼저 온다 (착수 전 확인이 먼저)', () => {
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    const pre = screen.getByLabelText('필요 사항')
    const desc = screen.getByLabelText('상세 내용')
    // DOCUMENT_POSITION_FOLLOWING(4): desc가 pre 뒤에 있다
    expect(pre.compareDocumentPosition(desc) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('계획값(기간·공수)이 서술 필드보다 먼저 오고, 블록 순서가 실행 패널과 같다', () => {
    render(<TaskModal state={{ mode: 'create' }} onClose={() => {}} onSwitch={() => {}} />)
    const after = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    const start = screen.getByLabelText(/시작일/)
    const pre = screen.getByLabelText('필요 사항')
    const checklist = screen.getByText('완료 조건 체크리스트')
    const desc = screen.getByLabelText('상세 내용')
    expect(after(start, pre)).toBe(true) // 기간이 먼저 — 첫 화면에 필수값
    expect(after(pre, checklist)).toBe(true) // 필요 사항 → 완료 조건
    expect(after(checklist, desc)).toBe(true) // 완료 조건 → 상세 (패널과 동일)
  })
})
