import { useId } from 'react'

/** 합(合) 마크 — 지붕(人)·가로획(一)·입 구(口). 모노 미니멀: 남색 그라데이션 타일에 흰 획 */
export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  const gid = useId() // 한 화면에 여러 개 그려도 그라데이션 id가 겹치지 않게
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#232B49" />
          <stop offset="1" stopColor="#3D477E" />
        </linearGradient>
      </defs>
      <rect width="28" height="28" rx="7" fill={`url(#${gid})`} />
      <path
        d="M5.5 12.8L14 4.8l8.5 8"
        fill="none"
        stroke="#ffffff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M9.5 15h9" stroke="#ffffff" strokeWidth="2.7" strokeLinecap="round" />
      <rect x="10.1" y="17.6" width="7.8" height="6" rx="1.9" fill="none" stroke="#ffffff" strokeWidth="2.5" />
    </svg>
  )
}
