import { useState } from 'react'
import { addDays, format } from 'date-fns'
import { toDate, weekDatesOf } from '../domain/dates'

export function useWeek() {
  const [anchor, setAnchor] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const week = weekDatesOf(anchor)
  const move = (days: number) => setAnchor(format(addDays(toDate(anchor), days), 'yyyy-MM-dd'))
  return {
    week,
    workWeek: week.slice(0, 5),
    prev: () => move(-7),
    next: () => move(7),
    today: () => setAnchor(format(new Date(), 'yyyy-MM-dd')),
  }
}
