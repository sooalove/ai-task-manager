import { describe, expect, it } from 'vitest'
import { barSpan } from './ganttUtils'

const WEEK = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']

describe('barSpan', () => {
  it('주 전체에 걸치면 col 1, span 5', () => {
    expect(barSpan({ startDate: '2026-12-07', endDate: '2026-12-11' }, WEEK)).toEqual({ col: 1, span: 5 })
  })
  it('수~목이면 col 3, span 2', () => {
    expect(barSpan({ startDate: '2026-12-09', endDate: '2026-12-10' }, WEEK)).toEqual({ col: 3, span: 2 })
  })
  it('주 바깥(이전 주~다음 주)으로 넘치면 잘라서 표시', () => {
    expect(barSpan({ startDate: '2026-11-30', endDate: '2026-12-18' }, WEEK)).toEqual({ col: 1, span: 5 })
  })
  it('주와 겹치지 않으면 null', () => {
    expect(barSpan({ startDate: '2026-12-14', endDate: '2026-12-18' }, WEEK)).toBeNull()
    expect(barSpan({ startDate: '2026-11-30', endDate: '2026-12-04' }, WEEK)).toBeNull()
  })
})
