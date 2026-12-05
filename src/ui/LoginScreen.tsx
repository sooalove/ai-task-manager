import { useState } from 'react'
import type { Member } from '../types'
import { useAppStore } from '../store/useAppStore'
import { BrandMark } from './components/BrandMark'

export function LoginScreen() {
  const store = useAppStore()
  const { parts, members } = store.data
  const [partId, setPartId] = useState(store.data.currentPartId ?? parts[0]?.id ?? '')
  const [selected, setSelected] = useState<Member | null>(null)
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)

  const partMembers = members.filter((m) => m.partId === partId)

  const tryLogin = async (member: Member, pw?: string) => {
    const r = await store.login(member.id, pw)
    if (!r.ok) setError(r.error)
  }

  const pick = (m: Member) => {
    setError(null)
    setPassword('')
    if (m.passwordHash) setSelected(m)
    else void tryLogin(m)
  }

  return (
    <div className="paper-grid flex min-h-screen flex-col items-center justify-center gap-7 p-4">
      <div className="animate-pop-in flex flex-col items-center gap-3 text-center">
        <BrandMark size={44} className="drop-shadow-sm" />
        <div>
          <h1 className="text-2xl font-bold tracking-tight">업무 일정·리소스 관리</h1>
          <p className="mt-1.5 text-sm text-ink-soft">사용할 파트와 본인 이름을 선택해 로그인하세요.</p>
        </div>
      </div>
      <div className="ui-card animate-pop-in flex w-full max-w-sm flex-col gap-4 p-6 shadow-raise">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="field-label">파트 선택</span>
          <select
            className="field py-2"
            value={partId}
            onChange={(e) => { setPartId(e.target.value); setSelected(null); setError(null) }}
          >
            {parts.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-1.5">
          {partMembers.length === 0 && (
            <p className="py-3 text-center text-sm text-ink-faint">이 파트에 구성원이 없습니다.</p>
          )}
          {partMembers.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => pick(m)}
              className={`flex items-center gap-3 rounded-ctl border px-3 py-2 text-left text-sm transition-colors ${
                selected?.id === m.id
                  ? 'border-focus bg-accent-soft shadow-card'
                  : 'border-line bg-surface hover:border-line-strong hover:bg-sunken'
              }`}
            >
              <span
                aria-hidden
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  m.role === 'LEADER' ? 'bg-accent text-white' : 'bg-accent-soft text-accent'
                }`}
              >
                {m.name.charAt(0)}
              </span>
              <span className="flex-1 font-medium">{m.name}</span>
              <span className="text-xs text-ink-faint">
                {m.role === 'LEADER' ? '파트장' : '파트원'}{m.passwordHash ? ' · 🔒' : ''}
              </span>
            </button>
          ))}
        </div>
        {selected && (
          <form
            className="flex flex-col gap-2.5 border-t border-line pt-4"
            onSubmit={(e) => { e.preventDefault(); void tryLogin(selected, password) }}
          >
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="field-label">비밀번호</span>
              <input
                type="password"
                autoFocus
                className="field py-2"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-primary py-2 text-sm">
              로그인
            </button>
          </form>
        )}
        {error && <p className="text-sm font-medium text-risk-text">{error}</p>}
      </div>
      <p className="max-w-sm text-center text-xs leading-5 text-ink-faint">
        비밀번호는 이 브라우저에만 저장되는 간이 보호 장치입니다. 로그인 후 설정에서 비밀번호를 지정할 수 있습니다.
      </p>
    </div>
  )
}
