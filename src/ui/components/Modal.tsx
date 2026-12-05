import { useEffect, useRef, type ReactNode } from 'react'

export function Modal({ title, onClose, children }: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  // Esc는 포커스 위치와 무관하게 동작해야 한다 (document 레벨)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
        return
      }
      // 포커스 트랩: Tab이 모달 밖으로 나가지 않게 순환
      if (e.key !== 'Tab' || !panelRef.current) return
      const focusables = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement
      if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      } else if (e.shiftKey && active === first) {
        e.preventDefault()
        last.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  // 열릴 때 모달 안으로 포커스를 가져온다 — 닫기(✕)보다 본문의 첫 입력칸을 우선한다
  useEffect(() => {
    const panel = panelRef.current
    if (!panel || panel.contains(document.activeElement)) return
    const target =
      bodyRef.current?.querySelector<HTMLElement>('input:not([disabled]), select, textarea, button')
      ?? panel.querySelector<HTMLElement>('button')
    target?.focus()
  }, [])

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="animate-pop-in flex max-h-[90vh] w-full max-w-xl flex-col rounded-card border border-line bg-surface shadow-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between rounded-t-card border-b border-line bg-surface px-5 py-3.5">
          <h2 className="text-[15px] font-bold tracking-tight">{title}</h2>
          <button
            className="btn btn-quiet -mr-1.5 h-7 w-7 rounded-full p-0 text-sm"
            onClick={onClose}
            aria-label="닫기"
          >✕</button>
        </div>
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  )
}
