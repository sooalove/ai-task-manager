import type { ReactNode } from 'react'

export function Modal({ title, onClose, children }: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="animate-pop-in max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-card border border-line bg-surface shadow-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between rounded-t-card border-b border-line bg-surface px-5 py-3.5">
          <h2 className="text-[15px] font-bold tracking-tight">{title}</h2>
          <button
            className="btn btn-quiet -mr-1.5 h-7 w-7 rounded-full p-0 text-sm"
            onClick={onClose}
            aria-label="닫기"
          >✕</button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  )
}
