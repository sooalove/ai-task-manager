import { render, screen, cleanup } from '@testing-library/react'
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

  it('하위 TASK는 상위 TASK의 주기를 상속', () => {
    const store = useAppStore.getState()

    // 상위 TASK 생성 (WEEKLY cycle)
    const createResult = store.createTask({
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

    if (!createResult.ok) throw new Error(createResult.error)

    // 현재 상태에서 부모 TASK 획득
    const freshState = useAppStore.getState()
    const parentTask = freshState.data.tasks.find((t) => t.title === '주간 상위')!
    const parentTaskId = parentTask.id

    // 하위 TASK 생성 모달 렌더
    const { container } = render(
      <TaskModal
        state={{ mode: 'create', parentTaskId }}
        onClose={() => {}}
        onSwitch={() => {}}
      />,
    )

    // 하위 TASK 생성 시 업무 주기 select가 없어야 함 (상위 주기 상속)
    const cycleLabels = Array.from(container.querySelectorAll('label')).filter(
      (label) => label.textContent?.includes('업무 주기'),
    )
    expect(cycleLabels.length).toBe(0)

    // 모달 UI 확인: 담당자 필수 표시
    const assigneeText = Array.from(container.querySelectorAll('label'))
      .map((l) => l.textContent)
      .find((t) => t?.includes('담당자') && t?.includes('필수'))
    expect(assigneeText).toBeTruthy()
  })
})
