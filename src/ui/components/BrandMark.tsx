/** 합(合) 마크 — 두 획이 만나 사람(人)이자 산이 되고, 가로획이 합을 완성한다 */
export function BrandMark({ size = 26, className }: { size?: number; className?: string }) {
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
        d="M8 20.5L14 8l6 12.5"
        fill="none"
        stroke="#ffffff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M10.8 16.6h6.4" stroke="#D96C4F" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}
