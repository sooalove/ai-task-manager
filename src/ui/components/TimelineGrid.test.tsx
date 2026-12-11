import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TimelineHeader } from './TimelineGrid'

describe('TimelineHeader 날짜별 수행시간 합계', () => {
  afterEach(() => cleanup())

  const days = ['2026-12-07', '2026-12-08', '2026-12-09']

  it('주 단위: 합계가 있는 날짜 옆에 시간이 보이고 없는 날은 생략한다', () => {
    render(
      <TimelineHeader
        days={days} scale="week" today="2026-12-09" label="TASK"
        dayTotals={{ '2026-12-07': 3.5, '2026-12-08': 8 }}
      />,
    )
    expect(screen.getByText('3.5h')).toBeInTheDocument()
    expect(screen.getByText('8h')).toBeInTheDocument()
    expect(screen.getAllByText(/h$/)).toHaveLength(2) // 12-09는 기록 없음 → 표기 없음
  })

  it('dayTotals를 주지 않으면 기존과 동일하게 날짜만 보인다', () => {
    render(<TimelineHeader days={days} scale="week" today="2026-12-09" label="TASK" />)
    expect(screen.queryByText(/h$/)).toBeNull()
  })

  it('월 단위에서도 날짜 아래 합계가 보인다', () => {
    render(
      <TimelineHeader
        days={days} scale="month" today="2026-12-09" label="TASK"
        dayTotals={{ '2026-12-09': 2 }}
      />,
    )
    expect(screen.getByText('2h')).toBeInTheDocument()
  })
})
