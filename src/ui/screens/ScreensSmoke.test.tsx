import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeSeed } from '../../data/seed'
import { useAppStore } from '../../store/useAppStore'
import { PartOverview } from './PartOverview'
import { SettingsScreen } from './SettingsScreen'
import { TemplatesScreen } from './TemplatesScreen'

describe('화면 렌더 스모크', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })
  afterEach(() => cleanup())

  it('파트 전체: TASK별 탭이 기본 렌더되고 파트원별 탭으로 전환된다', () => {
    render(<PartOverview />)
    expect(screen.getByText('전체 상태')).toBeInTheDocument()
    expect(screen.getAllByText(/CRM 시스템 배포/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText('👥 파트원별 주간현황'))
    expect(screen.getByText(/파트원 \(가동률\)/)).toBeInTheDocument()
    expect(screen.getAllByText(/박대리/).length).toBeGreaterThan(0)
  })

  it('템플릿 화면이 시드 템플릿을 렌더한다', () => {
    render(<TemplatesScreen />)
    expect(screen.getByText('반복 업무 템플릿')).toBeInTheDocument()
    expect(screen.getByText('BI/DW 데이터 추출')).toBeInTheDocument()
    expect(screen.getAllByText('다음 주기 생성').length).toBeGreaterThan(0)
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
