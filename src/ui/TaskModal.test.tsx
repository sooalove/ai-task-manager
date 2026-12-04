import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { makeSeed } from '../data/seed'
import { useAppStore } from '../store/useAppStore'
import { TaskModal } from './TaskModal'

describe('TaskModal', () => {
  beforeEach(() => {
    useAppStore.setState({ data: makeSeed('2026-12-09'), loadError: false })
  })

  afterEach(() => {
    cleanup()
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
})
