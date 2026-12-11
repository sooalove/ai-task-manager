import { useCallback, useEffect, useRef, useState } from 'react'
import App from './App'
import { ServerLoginScreen } from './ui/ServerLoginScreen'
import { ChangePasswordScreen } from './ui/ChangePasswordScreen'
import { getToken, probeServer, serverLogout, serverSetPassword, setServerMode, setToken } from './data/backend'
import { RemoteRepository } from './data/remoteRepository'
import { useAppStore } from './store/useAppStore'

type Phase =
  | { kind: 'loading' }
  | { kind: 'login'; empty: boolean }
  | { kind: 'change-password'; memberId: string; name: string; employeeNo?: string }
  | { kind: 'ready'; mode: 'server' | 'local' }

/**
 * 시작 시 서버를 찾아 연결한다.
 * - 서버가 있으면: 로그인 → 서버 상태를 받아 저장소를 교체하고, 주기적으로 변경을 받아온다
 * - 서버가 없으면: 기존처럼 이 브라우저에 저장 (단독 사용)
 */
export function Bootstrap() {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [syncError, setSyncError] = useState<string | null>(null)
  const repoRef = useRef<RemoteRepository | null>(null)

  const connect = useCallback(async () => {
    const probe = await probeServer()
    setServerMode(probe.available)
    if (!probe.available) { setPhase({ kind: 'ready', mode: 'local' }); return }
    if (probe.empty || !getToken()) { setPhase({ kind: 'login', empty: probe.empty }); return }

    const store = useAppStore.getState()
    const repo = new RemoteRepository({
      token: getToken()!,
      onRemoteChange: (data) => useAppStore.getState().receiveRemote(data),
      onError: (m) => setSyncError(m),
      onConflict: (n) =>
        setSyncError(`다른 사람이 같은 항목을 먼저 수정해 ${n}건은 반영되지 않았습니다. 화면을 최신 내용으로 갱신했습니다.`),
      onUnauthorized: () => { setToken(null); setPhase({ kind: 'login', empty: false }) },
    })
    try {
      const data = await repo.prime({})
      const me = data.members.find((m) => m.id === repo.memberId)
      // 초기 비밀번호 상태면 바꾸기 전에는 들어갈 수 없다
      if (repo.mustChangePassword && me) {
        setPhase({ kind: 'change-password', memberId: me.id, name: me.name, employeeNo: me.employeeNo })
        return
      }
      store.attachRepository(repo, {
        ...data,
        loggedInMemberId: me?.id,
        currentMemberId: me?.id,
        currentPartId: me?.partId,
      })
      repo.startPolling(5000)
      repoRef.current = repo
      setPhase({ kind: 'ready', mode: 'server' })
    } catch {
      setToken(null)
      setPhase({ kind: 'login', empty: false })
    }
  }, [])

  useEffect(() => { void connect() }, [connect])

  // 서버 모드에서 로그아웃하면 토큰을 지우고 로그인 화면으로 되돌린다
  useEffect(() => {
    if (phase.kind !== 'ready' || phase.mode !== 'server') return
    return useAppStore.subscribe((s, prev) => {
      if (prev.data.loggedInMemberId && !s.data.loggedInMemberId) {
        repoRef.current?.stopPolling()
        void serverLogout().then(() => setPhase({ kind: 'login', empty: false }))
      }
    })
  }, [phase])

  // 창을 닫기 전 남은 변경분을 밀어 넣는다
  useEffect(() => {
    const flush = () => { void repoRef.current?.flush() }
    window.addEventListener('beforeunload', flush)
    document.addEventListener('visibilitychange', flush)
    return () => {
      window.removeEventListener('beforeunload', flush)
      document.removeEventListener('visibilitychange', flush)
    }
  }, [])

  if (phase.kind === 'loading') {
    return (
      <div className="paper-grid flex min-h-screen items-center justify-center p-4">
        <p className="text-sm text-ink-soft">연결하는 중…</p>
      </div>
    )
  }
  if (phase.kind === 'login') {
    return <ServerLoginScreen empty={phase.empty} onReady={() => { setPhase({ kind: 'loading' }); void connect() }} />
  }
  if (phase.kind === 'change-password') {
    return (
      <ChangePasswordScreen
        name={phase.name}
        employeeNo={phase.employeeNo}
        onSubmit={async (password) => {
          await serverSetPassword(phase.memberId, password)
          setPhase({ kind: 'loading' })
          await connect()
        }}
        onCancel={() => {
          void serverLogout().then(() => setPhase({ kind: 'login', empty: false }))
        }}
      />
    )
  }
  return (
    <>
      {syncError && (
        <div role="alert" className="sticky top-0 z-50 bg-risk-soft px-4 py-1.5 text-center text-xs font-medium text-risk-text">
          동기화 실패: {syncError} — 변경 내용이 서버에 반영되지 않았을 수 있습니다.
          <button className="ml-2 underline underline-offset-2" onClick={() => setSyncError(null)}>닫기</button>
        </div>
      )}
      <App serverMode={phase.mode === 'server'} />
    </>
  )
}
