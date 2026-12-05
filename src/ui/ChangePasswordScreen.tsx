import { useState } from 'react'
import { validateNewPassword } from '../domain/employee'
import { BrandMark } from './components/BrandMark'

/** 초기 비밀번호 상태에서 반드시 거치는 변경 화면 */
export function ChangePasswordScreen({ name, employeeNo, onSubmit, onCancel }: {
  name: string
  employeeNo?: string
  onSubmit: (password: string) => Promise<void>
  onCancel?: () => void
}) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    const err = validateNewPassword(password, employeeNo)
    if (err) { setError(err); return }
    if (password !== confirm) { setError('두 번 입력한 비밀번호가 다릅니다.'); return }
    setBusy(true)
    setError(null)
    try {
      await onSubmit(password)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="paper-grid flex min-h-screen flex-col items-center justify-center gap-7 p-4">
      <div className="animate-pop-in flex flex-col items-center gap-3 text-center">
        <BrandMark size={44} className="drop-shadow-sm" />
        <div>
          <h1 className="text-2xl font-bold tracking-tight">비밀번호 변경</h1>
          <p className="mt-1.5 text-sm text-ink-soft">
            {name}님, 초기 비밀번호를 사용 중입니다. 계속하려면 새 비밀번호를 설정하세요.
          </p>
        </div>
      </div>
      <form
        className="ui-card animate-pop-in flex w-full max-w-sm flex-col gap-3 p-6 shadow-raise"
        onSubmit={(e) => { e.preventDefault(); void submit() }}
      >
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="field-label">새 비밀번호 (8자 이상)</span>
          <input type="password" autoFocus className="field py-2" value={password}
            onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="field-label">새 비밀번호 확인</span>
          <input type="password" className="field py-2" value={confirm}
            onChange={(e) => setConfirm(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm font-medium text-risk-text">{error}</p>}
        <button type="submit" className="btn btn-primary py-2 text-sm" disabled={busy}>
          {busy ? '변경 중…' : '변경하고 시작하기'}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-ghost py-2 text-sm" onClick={onCancel}>
            로그아웃
          </button>
        )}
      </form>
      <p className="max-w-sm text-center text-xs leading-5 text-ink-faint">
        초기 비밀번호는 <b>사번1234!</b> 입니다. 다른 비밀번호로 바꿔야 계속할 수 있습니다.
      </p>
    </div>
  )
}
