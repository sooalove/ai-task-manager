import type { ReactNode } from 'react'

const TONES = {
  gray: 'bg-ink/6 text-ink-soft ring-ink/10',
  red: 'bg-risk-soft text-risk-text ring-risk/20',
  green: 'bg-load-ok-bg text-load-ok-text ring-load-ok-text/20',
  yellow: 'bg-notice-bg text-notice-text ring-notice-text/20',
  blue: 'bg-doing-soft text-doing-text ring-doing/20',
} as const

export function Badge({ children, tone = 'gray' }: { children: ReactNode; tone?: keyof typeof TONES }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-md px-1.5 py-px text-[11px] leading-4 font-semibold ring-1 ring-inset ${TONES[tone]}`}
    >
      {children}
    </span>
  )
}
