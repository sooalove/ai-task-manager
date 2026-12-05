import { useState } from 'react'
import { addDays, format } from 'date-fns'
import { toDate, weekDatesOf, weekendAdjustedAnchor } from '../domain/dates'

// 토/일에는 다가오는 주를 기본으로 보여준다 (그리드가 월~금이라 지난 주가 떠 버리는 혼란 방지)
const initialAnchor = () => weekendAdjustedAnchor(format(new Date(), 'yyyy-MM-dd'))

export function useWeek() {
  const [anchor, setAnchor] = useState(initialAnchor)
  const week = weekDatesOf(anchor)
  const move = (days: number) => setAnchor(format(addDays(toDate(anchor), days), 'yyyy-MM-dd'))
  return {
    week,
    workWeek: week.slice(0, 5),
    prev: () => move(-7),
    next: () => move(7),
    today: () => setAnchor(initialAnchor()),
    goTo: (iso: string) => setAnchor(iso),
  }
}
