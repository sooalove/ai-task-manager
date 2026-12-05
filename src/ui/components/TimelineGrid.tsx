import type { CSSProperties, ReactNode } from 'react'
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

/** 공통 날짜 머리글. 월 단위는 주차 밴드 + 날짜 숫자 2단, 그 외는 1단. */
export function TimelineHeader({ days, scale, today, label }: {
  days: string[]
  scale: PeriodScale
  today: string
  label?: ReactNode
}) {
  const month = scale === 'month'
  const groups = month ? weekGroups(days) : []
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
          className={`truncate text-center ${month ? 'px-0.5 pb-1.5 pt-0.5 text-[11px]' : 'px-1 py-2 text-xs'} ${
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
          style={{ gridColumn: idx + 2, gridRow: 1 }}
          className="border-x border-doing/15 bg-doing/[0.04]"
        />
      )}
    </div>
  )
}
