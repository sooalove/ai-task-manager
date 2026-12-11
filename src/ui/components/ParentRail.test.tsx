import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Task } from '../../types'
import { buildTaskViews } from '../../domain/progress'
import { ParentRail } from './ParentRail'

const WEEK = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']

function parentView() {
  const base = {
    partId: 'p', cycleType: 'SINGLE' as const, progress: 0, checklist: [],
    createdAt: '', updatedAt: '', estimatedHours: 2,
  }
  const tasks: Task[] = [
    { ...base, id: 'P', title: '배포 묶음', startDate: '2026-12-07', endDate: '2026-12-10', status: 'TODO' },
    { ...base, id: 'a', parentTaskId: 'P', title: 'A', startDate: '2026-12-07', endDate: '2026-12-08', status: 'IN_PROGRESS' },
    { ...base, id: 'b', parentTaskId: 'P', title: 'B', startDate: '2026-12-08', endDate: '2026-12-10', status: 'TODO' },
  ]
  return buildTaskViews(tasks)[0]
}

describe('ParentRail — 상위 TASK 묶음 레일', () => {
  afterEach(() => cleanup())

  it('하루별 활성 하위 수를 농담(밀도)으로 그린다', () => {
    render(<ParentRail view={parentView()} days={WEEK} />)
    const rail = screen.getByTestId('parent-rail-P')
    const cells = [...rail.querySelectorAll('[data-density]')]
    // 12-07: A만(1) / 12-08: A+B(2) / 12-09: B(1) / 12-10: B(1)
    expect(cells.map((c) => c.getAttribute('data-density'))).toEqual(['1', '2', '1', '1'])
  })

  it('완료된 하위는 밀도에서 빠진다', () => {
    const v = parentView()
    const done = {
      ...v,
      children: v.children.map((c) => (c.task.id === 'a' ? { ...c, status: 'DONE' as const } : c)),
    }
    render(<ParentRail view={done} days={WEEK} />)
    const cells = [...screen.getByTestId('parent-rail-P').querySelectorAll('[data-density]')]
    expect(cells.map((c) => c.getAttribute('data-density'))).toEqual(['0', '1', '1', '1'])
  })

  it('롤업 요약을 title로 제공하고 클릭을 전달한다', () => {
    const onClick = vi.fn()
    render(<ParentRail view={parentView()} days={WEEK} onClick={onClick} />)
    const rail = screen.getByTestId('parent-rail-P')
    expect(rail.title).toContain('하위 2건')
    expect(rail.title).toContain('4.0h')
    fireEvent.click(rail)
    expect(onClick).toHaveBeenCalled()
  })

  it('하위에 지연 위험이 있으면 리스크 테두리가 된다', () => {
    const { container } = render(<ParentRail view={parentView()} days={WEEK} atRisk />)
    expect(container.querySelector('.ring-risk\\/35')).not.toBeNull()
  })

  it('보는 기간 밖이면 그리지 않는다', () => {
    render(<ParentRail view={parentView()} days={['2027-01-04']} />)
    expect(screen.queryByTestId('parent-rail-P')).toBeNull()
  })
})
