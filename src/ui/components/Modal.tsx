import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export function Modal({ title, onClose, children, footer }: {
  title: string
  onClose: () => void
  children: ReactNode
  /** 스크롤 영역 밖(하단 고정)에 둘 버튼 줄 — 긴 내용에서도 항상 보인다 */
  footer?: ReactNode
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

  // 포털: 트리거가 어디에 있든(backdrop-filter가 걸린 헤더 안이라도) 오버레이는
  // 항상 뷰포트 기준이어야 한다 — fixed는 filter/transform 조상에 갇힌다
  // 배경 클릭으로는 닫지 않는다 — 한창 입력하다 실수로 바깥을 눌러
  // 작성 내용이 날아가는 사고 방지. 닫기는 ✕·하단 닫기·Esc로만.
  return createPortal(
    <div className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-[2px]">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="animate-pop-in flex max-h-[90vh] w-full max-w-xl flex-col rounded-card border border-line bg-surface shadow-pop"
      >
        <div className="flex items-center justify-between rounded-t-card border-b border-line bg-surface px-5 py-3.5">
          <h2 className="text-[15px] font-bold tracking-tight">{title}</h2>
          <button
            className="btn btn-quiet -mr-1.5 h-7 w-7 rounded-full p-0 text-sm"
            onClick={onClose}
            aria-label="닫기"
          >✕</button>
        </div>
        {/* overflow-anchor 차단: 입력칸을 늘릴 때 브라우저가 스크롤을 따라 내려
            위 내용이 사라진 것처럼 보이는 현상 방지 */}
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-4 [overflow-anchor:none]">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 rounded-b-card border-t border-line bg-surface px-5 py-2.5">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
