import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeSeed } from '../../data/seed'
import { useAppStore } from '../../store/useAppStore'
import { PartOverview } from './PartOverview'
import { SettingsScreen } from './SettingsScreen'
import { TemplatesScreen } from './TemplatesScreen'
import { resetSessionView } from '../usePeriod'

describe('화면 렌더 스모크', () => {
  beforeEach(() => {
    resetSessionView()
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => cleanup())

  it('파트 전체: TASK별 탭이 기본 렌더되고 파트원별 탭으로 전환된다', () => {
    render(<PartOverview />)
    expect(screen.getByText('전체 상태')).toBeInTheDocument()
    expect(screen.getAllByText(/CRM 시스템 배포/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText('👥 파트원별 현황'))
    expect(screen.getByText(/파트원 \(가동률\)/)).toBeInTheDocument()
    expect(screen.getAllByText(/박대리/).length).toBeGreaterThan(0)
  })

  it('템플릿 화면이 시드 템플릿을 렌더한다', () => {
    render(<TemplatesScreen />)
    expect(screen.getByText('업무 프로세스 템플릿')).toBeInTheDocument()
    expect(screen.getByText('BI/DW 데이터 추출')).toBeInTheDocument()
    // '다음 주기 생성'은 반복 설정으로 대체되어 제거됨
    expect(screen.queryByText('다음 주기 생성')).toBeNull()
    expect(screen.queryByText('전체 다음 주기 생성')).toBeNull()
  })

  it('템플릿 카드가 하위 TASK 목록을 보여준다', () => {
    const d = useAppStore.getState().data
    const tpl = d.templates[0]
    useAppStore.setState({
      data: {
        ...d,
        currentPartId: tpl.partId,
        templates: [{
          ...tpl,
          children: [
            { title: '자료 수집', estimatedHours: 2, checklist: [{ text: '원장 확인' }] },
            { title: '보고서 작성', estimatedHours: 3, checklist: [] },
          ],
        }],
      },
    })
    render(<TemplatesScreen />)
    expect(screen.getByText('자료 수집')).toBeInTheDocument()
    expect(screen.getByText('보고서 작성')).toBeInTheDocument()
    expect(screen.getByText('하위 2개')).toBeInTheDocument()
    expect(screen.getByText('☑ 1')).toBeInTheDocument() // 하위의 체크리스트 개수
  })

  it('설정 화면이 기본값과 구성원을 렌더한다', () => {
    render(<SettingsScreen />)
    expect(screen.getByText('근무 기준')).toBeInTheDocument()
    expect(screen.getByText('데이터 백업')).toBeInTheDocument()
    expect(screen.getByText(/김파트장/)).toBeInTheDocument()
  })
})

describe('TASK별 탭 완료 제외', () => {
  beforeEach(() => {
    resetSessionView()
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => cleanup())

  it('완료 제외를 체크하면 완료된 하위 TASK가 숨는다', () => {
    render(<PartOverview />)
    fireEvent.click(screen.getByText('📋 TASK별 진행현황'))
    expect(screen.getAllByText(/배포 계획서 작성/).length).toBeGreaterThan(0) // 시드의 DONE 하위
    fireEvent.click(screen.getByLabelText('완료 제외'))
    expect(screen.queryByText(/배포 계획서 작성/)).toBeNull()
  })
})

describe('커스텀 속성 end-to-end', () => {
  beforeEach(() => {
    resetSessionView()
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => cleanup())

  it('설정에서 구분 기준 속성을 만들면 TASK별 탭에 정렬 기준이 생기고 배지가 보인다', () => {
    // 속성 정의 + 기존 TASK에 값 지정
    const r = useAppStore.getState().saveCustomField({
      name: '업무구분', isHeader: true, options: [{ label: '운영' }, { label: '개발' }],
    })
    expect(r).toMatchObject({ ok: true })
    const d = useAppStore.getState().data
    const field = d.settings.find((s) => s.partId === d.currentPartId)!.customFields[0]
    const crm = d.tasks.find((t) => t.title === 'CRM 시스템 배포')!
    useAppStore.getState().updateTask(crm.id, { customFields: { [field.id]: field.options[1].id } })

    render(<PartOverview />)
    expect(screen.getByLabelText('정렬 기준')).toBeInTheDocument()
    expect(screen.getAllByText('개발').length).toBeGreaterThan(0) // 제목 앞 배지
    fireEvent.change(screen.getByLabelText('정렬 기준'), { target: { value: field.id } })
    expect(screen.getAllByText(/CRM 시스템 배포/).length).toBeGreaterThan(0)
  })
})

describe('기간 밖 TASK 단서와 중립 셀 (H1·M10)', () => {
  beforeEach(() => {
    resetSessionView()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T10:00:00')) // 주간 뷰 12/7~12/11
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('TASK별 탭: 보는 기간 밖 TASK에 날짜 칩이 붙고 클릭하면 그 기간으로 이동한다', () => {
    const d = useAppStore.getState().data
    const part = d.parts[0]
    useAppStore.setState({
      data: {
        ...d,
        currentPartId: part.id,
        tasks: [
          ...d.tasks,
          {
            id: 'far1', partId: part.id, cycleType: 'SINGLE', title: '먼 기간 작업',
            assigneeId: d.members[0].id, startDate: '2026-11-23', endDate: '2026-11-27',
            status: 'TODO', estimatedHours: 3, progress: 0, checklist: [],
            createdAt: '', updatedAt: '',
          },
        ],
      },
    })
    render(<PartOverview />)
    const chip = screen.getByTitle(/2026-11-23 ~ 2026-11-27 일정/)
    expect(chip.textContent).toContain('11-23~11-27')
    expect(chip.textContent).toContain('←') // 과거 방향
    fireEvent.click(chip)
    // 이동 후에는 바가 그려지므로 칩이 사라진다
    expect(screen.queryByTitle(/2026-11-23 ~ 2026-11-27 일정/)).toBeNull()
  })

  it('파트원별 탭: 배정이 없는 날은 여유(🟡)가 아니라 중립 칸으로 보인다', () => {
    const d = useAppStore.getState().data
    const part = d.parts[0]
    // 모든 TASK를 지워 배정 0 상태로 만든다
    useAppStore.setState({ data: { ...d, currentPartId: part.id, tasks: [] } })
    render(<PartOverview />)
    fireEvent.click(screen.getByText('👥 파트원별 현황'))
    // 격자에는 노랑 경고가 없다 (남는 하나는 '여유만' 필터 칩)
    const yellows = screen.queryAllByText(/🟡/)
    expect(yellows).toHaveLength(1)
    expect(yellows[0].textContent).toContain('여유만')
    expect(screen.getAllByText('배정 없음').length).toBeGreaterThan(0)
  })
})

describe('파트 전체 마감 항목 (2차 진단 M5·H4·M6)', () => {
  beforeEach(() => {
    resetSessionView()
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => cleanup())

  it('필터로 빈 결과가 되면 필터 초기화 버튼이 보인다', () => {
    render(<PartOverview />)
    fireEvent.click(screen.getByText('🚨 지연 임박만')) // 용어 통일된 라벨
    fireEvent.change(screen.getByDisplayValue('전체 상태'), { target: { value: 'DONE' } })
    expect(screen.getByText('조건에 맞는 TASK가 없습니다.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '필터 초기화' }))
    expect(screen.getAllByText(/CRM 시스템 배포/).length).toBeGreaterThan(0)
  })

  it('파트 전체에서 저장하면 저장됨 피드백이 보인다', () => {
    render(<PartOverview />)
    fireEvent.click(screen.getAllByText(/긴급 보안 패치 적용/)[0])
    fireEvent.change(screen.getByLabelText(/^제목/), { target: { value: '긴급 보안 패치 적용 v2' } })
    fireEvent.click(screen.getByText('저장'))
    expect(screen.getByText(/저장됨/)).toBeInTheDocument()
  })
})
