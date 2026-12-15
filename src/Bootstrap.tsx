import { useCallback, useEffect, useRef, useState } from 'react'
import App from './App'
import { ServerLoginScreen } from './ui/ServerLoginScreen'
import { ChangePasswordScreen } from './ui/ChangePasswordScreen'
import { getToken, probeServer, serverLogout, serverSetPassword, setServerMode, setToken } from './data/backend'
import { RemoteRepository } from './data/remoteRepository'
import { useAppStore } from './store/useAppStore'

type Phase =
  | { kind: 'loading' }
  | { kind: 'offline' } // 서버에 연결 불가 — 이 앱은 서버 전용이라 여기서 멈추고 재시도만 받는다
  | { kind: 'login'; empty: boolean }
  | { kind: 'change-password'; memberId: string; name: string; employeeNo?: string }
  | { kind: 'ready' }

/**
 * 시작 시 서버를 찾아 연결한다 — 서버 전용.
 * 여러 명이 함께 쓰는 앱이므로 브라우저 로컬 저장(단독 모드)은 없다:
 * 서버가 안 보이면 자동 재시도 후 '연결 실패' 화면에서 멈춘다.
 * (조용히 localStorage로 빠지면 브라우저마다 데이터가 갈라진다)
 */
export function Bootstrap() {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [syncError, setSyncError] = useState<string | null>(null)
  const repoRef = useRef<RemoteRepository | null>(null)

  const connect = useCallback(async () => {
    // 일시적 지연·재기동 중일 수 있으니 짧게 두 번 더 두드려 본다
    let probe = await probeServer()
    for (let i = 0; i < 2 && !probe.available; i++) {
      await new Promise((r) => setTimeout(r, 700))
      probe = await probeServer()
    }
    setServerMode(true)
    if (!probe.available) { setPhase({ kind: 'offline' }); return }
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
      repo.startPolling(5000) // 안전망 폴링 — 실시간 스트림이 끊겨도 5초 안에 따라잡는다
      repo.startLive() // 다른 사람의 변경을 즉시 받아오는 실시간 스트림 (공동 편집)
      repoRef.current = repo
      setPhase({ kind: 'ready' })
    } catch {
      setToken(null)
      setPhase({ kind: 'login', empty: false })
    }
  }, [])

  useEffect(() => { void connect() }, [connect])

  // 로그아웃하면 토큰을 지우고 로그인 화면으로 되돌린다
  useEffect(() => {
    if (phase.kind !== 'ready') return
    return useAppStore.subscribe((s, prev) => {
      if (prev.data.loggedInMemberId && !s.data.loggedInMemberId) {
        repoRef.current?.stopPolling()
        repoRef.current?.stopLive()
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
  if (phase.kind === 'offline') {
    return (
      <div className="paper-grid flex min-h-screen items-center justify-center p-4">
        <div className="ui-card animate-pop-in flex w-full max-w-sm flex-col gap-3 p-6 text-sm shadow-raise">
          <p className="m-0 font-semibold text-risk-text">서버에 연결할 수 없습니다.</p>
          <p className="m-0 leading-6 text-ink-soft">
            이 앱은 공유 서버에서만 동작합니다. 서버가 켜져 있는지, 주소가 맞는지 확인한 뒤
            다시 연결해 주세요. (브라우저에서 <code className="rounded bg-sunken px-1">/api/health</code>가
            열리면 정상입니다)
          </p>
          <button className="btn btn-primary py-2"
            onClick={() => { setPhase({ kind: 'loading' }); void connect() }}>다시 연결</button>
        </div>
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
      <App />
    </>
  )
}
