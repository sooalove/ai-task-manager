import { useState, type PointerEvent } from 'react'

/**
 * 분할 폭 상태 — 마우스로 조절한 값을 브라우저에 기억해 다음에도 그 폭으로 연다.
 * localStorage는 보조 편의 기능이라 실패(시크릿 모드 등)해도 조용히 기본값으로 동작한다.
 */
export function useSplitWidth(key: string, fallback: number, min: number, max: number) {
  const [width, setWidth] = useState(() => {
    try {
      const v = Number(localStorage.getItem(key))
      return v >= min && v <= max ? v : fallback
    } catch {
      return fallback
    }
  })
  const set = (v: number) => {
    const clamped = Math.min(max, Math.max(min, Math.round(v)))
    setWidth(clamped)
    try {
      localStorage.setItem(key, String(clamped))
    } catch { /* 저장 불가 환경 — 이번 세션 동안만 유지 */ }
  }
  return [width, set] as const
}

/**
 * 세로 분할선 — 좌우로 끌어 양쪽 영역의 폭을 조절한다.
 * invert: 핸들 오른쪽 영역의 폭을 조절할 때 (왼쪽으로 끌면 커진다)
 */
export function SplitHandle({ label, value, min, max, onChange, invert = false, className = '' }: {
  label: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  invert?: boolean
  className?: string
}) {
  const start = (e: PointerEvent) => {
    e.preventDefault() // 드래그 중 텍스트 선택 방지
    const x0 = e.clientX
    const w0 = value
    const onMove = (ev: globalThis.PointerEvent) => {
      const dx = ev.clientX - x0
      onChange(Math.min(max, Math.max(min, w0 + (invert ? -dx : dx))))
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title="끌어서 너비 조절"
      className={`group cursor-col-resize touch-none select-none items-stretch justify-center px-1 ${className}`}
      onPointerDown={start}
    >
      <span className="w-1 rounded-full bg-line transition-colors group-hover:bg-ink-faint group-active:bg-ink-faint" />
    </div>
  )
}
