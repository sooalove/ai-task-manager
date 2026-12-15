/** 합(合) 마크 — 두 획이 만나 사람(人)이자 산이 되고, 가로획이 합을 완성한다 */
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
        d="M6.5 21.8L14 6.2l7.5 15.6"
        fill="none"
        stroke="#ffffff"
        strokeWidth="3.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M10 16.9h8" stroke="#E2755B" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}
