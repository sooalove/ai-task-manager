/** 주간 부하 실루엣 — 앱의 아이덴티티 마크 (월~금 막대) */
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
      <rect x="5" y="13" width="3" height="9" rx="1.5" fill="rgba(255,255,255,0.5)" />
      <rect x="10" y="9" width="3" height="13" rx="1.5" fill="rgba(255,255,255,0.72)" />
      <rect x="15" y="6" width="3" height="16" rx="1.5" fill="#ffffff" />
      <rect x="20" y="11" width="3" height="11" rx="1.5" fill="rgba(255,255,255,0.6)" />
    </svg>
  )
}
