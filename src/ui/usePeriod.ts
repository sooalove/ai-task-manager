import { useState } from 'react'
import { addDays, addMonths, format, lastDayOfMonth, startOfMonth } from 'date-fns'
import { datesInRange, isWorkingDay, toDate, toISO, weekDatesOf, weekendAdjustedAnchor, type WorkCalendar } from '../domain/dates'

export type PeriodScale = 'day' | 'week' | 'month'

export const WEEKDAY_SHORT = ['일', '월', '화', '수', '목', '금', '토']

const isWeekend = (iso: string) => {
  const dow = toDate(iso).getDay()
  return dow === 0 || dow === 6
}
// cal을 주면 공휴일·근무 요일 설정까지 반영해 쉬는 날을 건너뛴다 (없으면 주말만)
const isOffDay = (iso: string, cal?: WorkCalendar) => (cal ? !isWorkingDay(iso, cal) : isWeekend(iso))
const toWeekday = (iso: string, dir: 1 | -1, cal?: WorkCalendar): string => {
  let d = iso
  while (isOffDay(d, cal)) d = toISO(addDays(toDate(d), dir))
  return d
}

// 표시용 날짜 배열: 일=하루(영업일), 주=월~금, 월=그 달의 평일 전체
export function displayDays(scale: PeriodScale, anchorISO: string, cal?: WorkCalendar): string[] {
  if (scale === 'day') return [toWeekday(anchorISO, 1, cal)]
  if (scale === 'week') return weekDatesOf(anchorISO).slice(0, 5)
  const start = startOfMonth(toDate(anchorISO))
  return datesInRange(toISO(start), toISO(lastDayOfMonth(start))).filter((d) => !isWeekend(d))
}

export function periodLabel(scale: PeriodScale, days: string[], anchorISO: string): string {
  if (scale === 'day') return `${days[0]} (${WEEKDAY_SHORT[toDate(days[0]).getDay()]})`
  if (scale === 'week') return `${days[0]} ~ ${days[days.length - 1]}`
  return format(toDate(anchorISO), 'yyyy년 M월')
}

export function movePrevNext(scale: PeriodScale, anchorISO: string, dir: 1 | -1, cal?: WorkCalendar): string {
  if (scale === 'day') return toWeekday(toISO(addDays(toDate(toWeekday(anchorISO, 1, cal)), dir)), dir, cal)
  if (scale === 'week') return toISO(addDays(toDate(anchorISO), 7 * dir))
  return toISO(addMonths(toDate(anchorISO), dir))
}

// 화면을 오갈 때 보던 기간·배율을 유지한다 (세션 내 메모리 — 탭 전환으로 리셋되지 않게)
const sessionView: { scale: PeriodScale; anchor: string | null } = { scale: 'week', anchor: null }

/** 현재 보는 기간이 '오늘'을 품고 있는지 — 월 전환 시 기준 결정에 쓴다 */
export function containsToday(scale: PeriodScale, anchorISO: string, todayISO: string, cal?: WorkCalendar): boolean {
  const days = displayDays(scale, anchorISO, cal)
  return days[0] <= todayISO && todayISO <= days[days.length - 1]
}

export function usePeriod(cal?: WorkCalendar) {
  const todayStr = format(new Date(), 'yyyy-MM-dd')
  const [scale, setScaleState] = useState<PeriodScale>(sessionView.scale)
  const [anchor, setAnchorState] = useState(() => sessionView.anchor ?? weekendAdjustedAnchor(todayStr))

  const setAnchor = (next: string | ((prev: string) => string)) =>
    setAnchorState((prev) => {
      const v = typeof next === 'function' ? next(prev) : next
      sessionView.anchor = v
      return v
    })

  // 배율 전환: 지금 보던 기간이 오늘과 무관하면 기준을 오늘로 되돌린다
  // (지난 주를 보다 '월'을 누르면 엉뚱한 지난 달로 점프하던 문제)
  const setScale = (next: PeriodScale) => {
    sessionView.scale = next
    setScaleState(next)
    if (!containsToday(scale, anchor, todayStr)) {
      const stillShowsToday = containsToday(next, anchor, todayStr)
      if (!stillShowsToday) setAnchor(weekendAdjustedAnchor(todayStr))
    }
  }

  const days = displayDays(scale, anchor, cal)
  return {
    scale,
    setScale,
    anchor,
    days,
    label: periodLabel(scale, days, anchor),
    showsToday: containsToday(scale, anchor, todayStr, cal),
    prev: () => setAnchor((a) => movePrevNext(scale, a, -1, cal)),
    next: () => setAnchor((a) => movePrevNext(scale, a, 1, cal)),
    today: () => setAnchor(weekendAdjustedAnchor(todayStr)),
    goTo: (iso: string) => setAnchor(iso),
  }
}

/** 테스트용 — 세션에 남은 기간 상태 초기화 */
export function resetSessionView() {
  sessionView.scale = 'week'
  sessionView.anchor = null
}
