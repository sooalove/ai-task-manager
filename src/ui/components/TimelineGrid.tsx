import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { toDate } from '../../domain/dates'
import { WEEKDAY_SHORT, type PeriodScale } from '../usePeriod'
import { dayHead } from './PeriodBar'

/* ──────────────────────────────────────────────────────────────
   타임라인 공통 열 체계
   한 화면의 모든 행(머리글·오버레이·부하 셀·TASK 바)은 같은 컨테이너 안에서
   `tl-row` 그리드(제목 열 + 날짜 열 N개)를 공유한다. 컨테이너 폭과 템플릿이
   같으므로 모든 행의 열 경계가 수학적으로 일치한다.
   날짜 열은 1-based barSpan.col에 제목 열 1칸을 더해 배치한다.
   ────────────────────────────────────────────────────────────── */

/** 월 단위에서 하루 열이 이보다 좁아지지 않는다(가로 스크롤로 전환). */
export const TL_DAY_MIN = 48

/** 타임라인 컨테이너에 열 체계 변수(+월 단위 최소 폭)를 지정한다. */
export function timelineVars(days: string[], scale: PeriodScale, labelWidth: string): CSSProperties {
  const style: Record<string, string | number> = {
    '--tl-cols': days.length,
    '--tl-label': labelWidth,
  }
  if (scale === 'month') style.minWidth = `calc(${labelWidth} + ${days.length * TL_DAY_MIN}px)`
  return style as CSSProperties
}

/** barSpan 결과(1-based)를 tl-row 그리드의 열 배치로 바꾼다. */
export const barColStyle = (span: { col: number; span: number }): CSSProperties => ({
  gridColumn: `${span.col + 1} / span ${span.span}`,
})

/** 표시 중인 평일들을 주 단위로 묶는다(월요일마다 새 묶음). */
export function weekGroups(days: string[]): Array<{ start: number; len: number; label: string }> {
  const groups: Array<{ start: number; len: number; label: string }> = []
  days.forEach((d, i) => {
    if (i === 0 || toDate(d).getDay() === 1) {
      groups.push({ start: i, len: 1, label: `${groups.length + 1}주차` })
    } else {
      groups[groups.length - 1].len += 1
    }
  })
  return groups
}

/** 주 시작(월요일) 열 인덱스 집합 — 주말 경계 구분선을 그릴 때 쓴다. */
export function weekStartSet(days: string[]): Set<number> {
  return new Set(weekGroups(days).slice(1).map((g) => g.start))
}

/** 0.5h 단위 시간을 짧게 (8 → '8h', 3.5 → '3.5h') */
const shortH = (h: number) => `${Math.round(h * 100) / 100}h`

/** 공통 날짜 머리글. 월 단위는 주차 밴드 + 날짜 숫자 2단, 그 외는 1단.
 *  dayTotals를 주면 날짜 옆/아래에 그 날의 수행시간 합계를 보여준다. */
export function TimelineHeader({ days, scale, today, label, dayTotals }: {
  days: string[]
  scale: PeriodScale
  today: string
  label?: ReactNode
  dayTotals?: Record<string, number>
}) {
  const month = scale === 'month'
  const groups = month ? weekGroups(days) : []
  const total = (d: string) => {
    const h = dayTotals?.[d]
    return h && h > 0 ? (
      <span
        title="내 TASK의 그 날 분량 합계 (예상 공수를 영업일로 나눈 값)"
        className={`block text-[10px] font-semibold leading-3 ${d === today ? 'text-doing' : 'text-ink-soft'}`}
      >
        {shortH(h)}
      </span>
    ) : null
  }
  return (
    <div className="tl-row sticky top-0 z-20 border-b border-line bg-surface">
      <div
        className="sticky left-0 z-10 flex items-end bg-surface px-3 pb-1.5 pt-2 text-[11px] font-semibold text-ink-soft"
        style={month ? { gridRow: '1 / span 2' } : undefined}
      >
        {label}
      </div>
      {groups.map((g, gi) => (
        <div
          key={g.start}
          style={{ gridColumn: `${g.start + 2} / span ${g.len}`, gridRow: 1 }}
          className={`truncate px-1.5 pt-1.5 text-[10px] font-semibold tracking-wide text-ink-faint ${
            gi > 0 ? 'border-l border-line-strong/80' : ''
          }`}
        >
          {g.label}
        </div>
      ))}
      {days.map((d, i) => (
        <div
          key={d}
          style={month ? { gridColumn: i + 2, gridRow: 2 } : undefined}
          className={`truncate text-center ${month ? 'px-0.5 pb-1 pt-0.5 text-[11px]' : 'px-1 py-1.5 text-xs'} ${
            d === today ? 'font-bold text-doing' : 'font-medium text-ink-faint'
          }`}
        >
          {month && d === today ? (
            <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-doing px-1 text-[10px] font-bold text-white">
              {dayHead(scale, d, WEEKDAY_SHORT)}
            </span>
          ) : (
            dayHead(scale, d, WEEKDAY_SHORT)
          )}
          {total(d)}
        </div>
      ))}
    </div>
  )
}

/** 오늘 열 워시 + (월 단위) 주 경계 세로선. 행들과 같은 열 체계의 오버레이. */
export function TodayOverlay({ days, scale, today }: {
  days: string[]
  scale: PeriodScale
  today: string
}) {
  // 일 단위(열 1개)는 머리글이 이미 오늘임을 보여주므로 워시를 생략한다
  const idx = days.length > 1 ? days.indexOf(today) : -1
  const month = scale === 'month'
  const seps = month ? weekGroups(days).slice(1) : []
  if (idx < 0 && seps.length === 0) return null
  return (
    <div aria-hidden className="tl-row pointer-events-none absolute inset-0">
      {seps.map((g) => (
        <div key={g.start} style={{ gridColumn: g.start + 2, gridRow: 1 }} className="border-l border-line-strong/60" />
      ))}
      {idx >= 0 && (
        <div
          data-today-col
          style={{ gridColumn: idx + 2, gridRow: 1 }}
          className="border-x border-doing/15 bg-doing/[0.04]"
        />
      )}
    </div>
  )
}

/**
 * 가로로 넘치는 타임라인을 담는 스크롤 컨테이너.
 * 더 볼 내용이 있으면 좌우 가장자리에 그라데이션 힌트를 띄우고, 월 단위에서는 오늘 열로 스크롤한다.
 */
export function TimelineScroller({ children, className = '', scrollToToday }: {
  children: ReactNode
  className?: string
  scrollToToday?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ left: false, right: false })

  // 같은 값이면 상태를 갱신하지 않는다 — 매 렌더마다 새 객체를 넣으면 무한 루프가 된다
  const sync = useCallback(() => {
    const el = ref.current
    if (!el) return
    const next = {
      left: el.scrollLeft > 4,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
    }
    setEdge((prev) => (prev.left === next.left && prev.right === next.right ? prev : next))
  }, [])

  useEffect(() => {
    sync()
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [sync])

  // 열이 많은 월 단위에서 오늘이 화면 밖이면 찾아가 준다
  useEffect(() => {
    if (!scrollToToday) return
    const el = ref.current
    const marker = el?.querySelector<HTMLElement>('[data-today-col]')
    if (!el || !marker) return
    const target = marker.offsetLeft - el.clientWidth / 2
    el.scrollLeft = Math.max(0, target)
    sync()
  }, [scrollToToday, sync])

  return (
    <div className="relative">
      <div ref={ref} className={className} onScroll={sync}>{children}</div>
      {edge.left && (
        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-8 rounded-l-card bg-gradient-to-r from-ink/12 to-transparent" />
      )}
      {edge.right && (
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-8 rounded-r-card bg-gradient-to-l from-ink/12 to-transparent" />
      )}
    </div>
  )
}
