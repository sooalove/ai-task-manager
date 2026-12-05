import { useState } from 'react'
import type { Member } from '../types'
import { useAppStore } from '../store/useAppStore'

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
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-gray-50 p-4 text-gray-900">
      <div className="text-center">
        <h1 className="text-2xl font-bold">파트 일정·리소스 관리</h1>
        <p className="mt-1 text-sm text-gray-500">사용할 파트와 본인 이름을 선택해 로그인하세요.</p>
      </div>
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-lg border bg-white p-5 shadow-sm">
        <label className="flex flex-col gap-1 text-sm">
          파트 선택
          <select
            className="rounded border px-2 py-1.5"
            value={partId}
            onChange={(e) => { setPartId(e.target.value); setSelected(null); setError(null) }}
          >
            {parts.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-2">
          {partMembers.length === 0 && (
            <p className="text-center text-sm text-gray-400">이 파트에 구성원이 없습니다.</p>
          )}
          {partMembers.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => pick(m)}
              className={`flex items-center justify-between rounded border px-3 py-2 text-left text-sm hover:bg-blue-50 ${
                selected?.id === m.id ? 'border-blue-500 bg-blue-50' : ''
              }`}
            >
              <span>👤 <span>{m.name}</span></span>
              <span className="text-xs text-gray-500">
                {m.role === 'LEADER' ? '파트장' : '파트원'}{m.passwordHash ? ' · 🔒' : ''}
              </span>
            </button>
          ))}
        </div>
        {selected && (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => { e.preventDefault(); void tryLogin(selected, password) }}
          >
            <label className="flex flex-col gap-1 text-sm">
              비밀번호
              <input
                type="password"
                autoFocus
                className="rounded border px-2 py-1.5"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button type="submit" className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700">
              로그인
            </button>
          </form>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
      <p className="max-w-sm text-center text-xs text-gray-400">
        비밀번호는 이 브라우저에만 저장되는 간이 보호 장치입니다. 로그인 후 설정에서 비밀번호를 지정할 수 있습니다.
      </p>
    </div>
  )
}
