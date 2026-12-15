/**
 * 합(合) 마크 — 글자의 세 부분을 그대로 담았다:
 * 지붕(人, 사람들) 아래 가로획(一, 하나로) · 입 구(口, 모이는 하나의 일)
 */
export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      aria-hidden="true"
      className={className}
    >
      <rect width="28" height="28" rx="7" fill="var(--color-accent)" />
      <path
        d="M5.5 12.8L14 4.8l8.5 8"
        fill="none"
        stroke="#ffffff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M9.5 15h9" stroke="#ffffff" strokeWidth="2.7" strokeLinecap="round" />
      <rect x="10.1" y="17.6" width="7.8" height="6" rx="1.7" fill="none" stroke="#E2755B" strokeWidth="2.5" />
    </svg>
  )
}
