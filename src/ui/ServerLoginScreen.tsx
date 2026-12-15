import { useEffect, useState } from 'react'
import { fetchRoster, serverLogin, serverSetup, type ServerMember } from '../data/backend'
import { BrandMark } from './components/BrandMark'

/** 서버 모드 로그인 — 비밀번호가 필수이고, 세션은 서버가 발급한다 */
export function ServerLoginScreen({ empty, onReady }: { empty: boolean; onReady: () => void }) {
  const [roster, setRoster] = useState<{ members: ServerMember[]; parts: { id: string; name: string }[] } | null>(null)
  const [partId, setPartId] = useState('')
  const [selected, setSelected] = useState<ServerMember | null>(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 첫 실행: 파트와 파트장을 만든다
  const [partName, setPartName] = useState('')
  const [leaderName, setLeaderName] = useState('')
  const [employeeNo, setEmployeeNo] = useState('')

  useEffect(() => {
    if (empty) return
    fetchRoster()
      .then((r) => { setRoster(r); setPartId((p) => p || r.parts[0]?.id || '') })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [empty])

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      onReady()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const shell = (children: React.ReactNode, caption: string) => (
    <div className="paper-grid flex min-h-screen flex-col items-center justify-center gap-7 p-4">
      <div className="animate-pop-in flex flex-col items-center gap-3 text-center">
        <BrandMark size={60} className="drop-shadow-sm" />
        <div>
          <h1 className="font-brand text-[26px] font-black tracking-[-0.03em]">합(HAP)</h1>
          <p className="mt-1.5 text-xs font-semibold tracking-[0.08em] text-ink-faint">
            HAP = <b className="text-ink-soft">H</b>armony · <b className="text-ink-soft">A</b>utomation · <b className="text-ink-soft">P</b>artnership
          </p>
          <p className="mt-1 text-[15px] text-ink-soft">사람 사이의 합(Harmony) · 일정의 합계(Automation) · 힘을 합치다(Partnership)</p>
          <p className="mt-1.5 text-sm text-ink-soft">{caption}</p>
        </div>
      </div>
      <div className="ui-card animate-pop-in flex w-full max-w-sm flex-col gap-4 p-6 shadow-raise">{children}</div>
      {error && <p className="max-w-sm text-center text-sm font-medium text-risk-text">{error}</p>}
    </div>
  )

  if (empty) {
    return shell(
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void run(() => serverSetup({ partName, leaderName, employeeNo }))
        }}
      >
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="field-label">파트 이름</span>
          <input className="field py-2" autoFocus value={partName} onChange={(e) => setPartName(e.target.value)} placeholder="예: 데이터파트" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="field-label">파트장 이름</span>
          <input className="field py-2" value={leaderName} onChange={(e) => setLeaderName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="field-label">사번 (숫자 6자리)</span>
          <input className="field py-2" inputMode="numeric" maxLength={6} value={employeeNo}
            onChange={(e) => setEmployeeNo(e.target.value.replace(/\D/g, ''))} />
        </label>
        <p className="m-0 text-xs leading-5 text-ink-faint">
          초기 비밀번호는 <b>{employeeNo ? `${employeeNo}1234!` : '사번1234!'}</b> 로 설정되며,
          첫 로그인에서 반드시 변경하게 됩니다.
        </p>
        <button type="submit" className="btn btn-primary py-2 text-sm" disabled={busy}>
          {busy ? '만드는 중…' : '시작하기'}
        </button>
      </form>,
      '처음 실행입니다. 파트와 파트장 계정을 만드세요.',
    )
  }

  if (!roster) return shell(<p className="py-6 text-center text-sm text-ink-faint">불러오는 중…</p>, '서버에 연결하는 중입니다.')

  const partMembers = roster.members.filter((m) => m.partId === partId)

  return shell(
    <>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="field-label">파트 선택</span>
        <select className="field py-2" value={partId}
          onChange={(e) => { setPartId(e.target.value); setSelected(null); setError(null) }}>
          {roster.parts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <div className="flex flex-col gap-1.5">
        {partMembers.length === 0 && <p className="py-3 text-center text-sm text-ink-faint">이 파트에 구성원이 없습니다.</p>}
        {partMembers.map((m) => (
          <button key={m.id} type="button"
            onClick={() => { setSelected(m); setPassword(''); setError(null) }}
            className={`flex items-center gap-3 rounded-ctl border px-3 py-2 text-left text-sm transition-colors ${
              selected?.id === m.id ? 'border-focus bg-accent-soft shadow-card' : 'border-line bg-surface hover:border-line-strong hover:bg-sunken'
            }`}>
            <span aria-hidden className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
              m.role === 'LEADER' ? 'bg-accent text-white' : 'bg-accent-soft text-accent'}`}>
              {m.name.charAt(0)}
            </span>
            <span className="flex-1 font-medium">{m.name}</span>
            <span className="text-xs text-ink-faint">
              {m.role === 'LEADER' ? '파트장' : '파트원'}{m.hasPassword ? ' · 🔒' : ' · 비밀번호 미설정'}
            </span>
          </button>
        ))}
      </div>
      {selected && (
        <form className="flex flex-col gap-2.5 border-t border-line pt-4"
          onSubmit={(e) => { e.preventDefault(); void run(() => serverLogin(selected.id, password)) }}>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="field-label">{selected.name} 비밀번호</span>
            <input type="password" autoFocus className="field py-2" value={password}
              onChange={(e) => setPassword(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-primary py-2 text-sm" disabled={busy}>
            {busy ? '확인 중…' : '로그인'}
          </button>
          {!selected.hasPassword ? (
            <p className="text-xs text-ink-faint">
              아직 비밀번호가 없는 계정입니다. 파트장에게 초기 비밀번호 설정을 요청하세요.
            </p>
          ) : (
            <p className="text-xs text-ink-faint">
              처음이라면 초기 비밀번호 <b>내 사번1234!</b> (사번 6자리 + 1234!)를 입력하세요.
              바로 새 비밀번호로 바꾸게 됩니다.
            </p>
          )}
        </form>
      )}
    </>,
    '본인 계정으로 로그인하세요. 데이터는 서버에서 함께 공유됩니다.',
  )
}
