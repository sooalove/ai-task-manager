import { useState } from 'react'
import { useAppStore } from './store/useAppStore'
import { LoginScreen } from './ui/LoginScreen'
import { BrandMark } from './ui/components/BrandMark'
import { MyDashboard } from './ui/screens/MyDashboard'
import { PartOverview } from './ui/screens/PartOverview'
import { TemplatesScreen } from './ui/screens/TemplatesScreen'
import { SettingsScreen } from './ui/screens/SettingsScreen'
import { FeedbackWidget } from './ui/feedback/FeedbackWidget'
import { resetSessionView } from './ui/usePeriod'

const NAV = [
  ['my', '내 일정'],
  ['part', '파트 전체'],
  ['templates', '업무 프로세스 템플릿'],
  ['settings', '설정'],
] as const
type Screen = (typeof NAV)[number][0]

function RecoveryScreen() {
  const store = useAppStore()
  const [importText, setImportText] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  return (
    <div className="paper-grid flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <div className="flex items-center gap-3">
        <BrandMark size={32} />
        <h1 className="text-xl font-bold tracking-tight">업무 일정·리소스 관리</h1>
      </div>
      <div className="ui-card flex w-full max-w-md flex-col gap-3 border-risk/30 p-5 text-sm shadow-raise">
        <p className="font-semibold text-risk-text">
          저장된 데이터를 읽지 못했습니다. 백업 JSON을 붙여넣어 복구하거나, 데모 데이터로 초기화하세요.
        </p>
        <textarea
          className="field text-xs"
          rows={4}
          placeholder="백업 JSON 붙여넣기"
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
        />
        <div className="flex gap-2">
          <button
            className="btn btn-ghost"
            onClick={() => {
              const r = store.importData(importText)
              if (!r.ok) setNotice(r.error)
            }}
          >가져오기</button>
          <button
            className="btn btn-danger"
            onClick={() => {
              if (window.confirm('저장된 내용을 버리고 데모 데이터로 초기화할까요?')) store.resetData()
            }}
          >데모 데이터로 초기화</button>
        </div>
        {notice && <p className="text-xs text-risk-text">{notice}</p>}
      </div>
    </div>
  )
}

export default function App({ serverMode = false }: { serverMode?: boolean } = {}) {
  const store = useAppStore()
  const { data, loadError } = store
  const [screen, setScreen] = useState<Screen>('my')

  const me = data.members.find((m) => m.id === data.loggedInMemberId)
  // 로그인한 사람이 바뀌면 첫 화면을 '내 일정'으로 되돌린다 (공용 PC에서 이전 사용자 화면이 남지 않게)
  const [lastMemberId, setLastMemberId] = useState(data.loggedInMemberId)
  if (data.loggedInMemberId !== lastMemberId) {
    setLastMemberId(data.loggedInMemberId)
    if (data.loggedInMemberId) {
      setScreen('my')
      resetSessionView()
    }
  }
  const myPart = data.parts.find((p) => p.id === me?.partId)

  if (loadError) return <RecoveryScreen /> // 손상 복구는 로그인 게이트보다 먼저
  // 서버 모드의 로그인은 Bootstrap이 맡는다 (여기서는 전환 순간만 비운다)
  if (!me) return serverMode ? null : <LoginScreen />

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-line bg-surface/90 backdrop-blur">
        <div className="flex w-full flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 lg:px-6">
          <div className="flex items-center gap-2.5">
            <BrandMark size={26} />
            <h1 className="text-[15px] font-bold tracking-tight">업무 일정·리소스 관리</h1>
          </div>
          <nav className="flex gap-1">
            {NAV.map(([key, label]) => (
              <button
                key={key}
                onClick={() => setScreen(key)}
                className={`rounded-full px-3.5 py-1 text-[13px] transition-colors ${
                  screen === key
                    ? 'bg-accent font-semibold text-white'
                    : 'font-medium text-ink-soft hover:bg-ink/6 hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 text-sm">
            <span className="hidden rounded-full border border-line bg-sunken px-3 py-1 text-xs font-medium text-ink-soft sm:inline-block">
              {myPart?.name} · 👤 {me.name}
              {me.role === 'LEADER' ? ' (파트장)' : ''}
            </span>
            <button
              className="btn btn-ghost px-2.5 py-1 text-xs"
              onClick={() => store.logout()}
            >
              로그아웃
            </button>
          </div>
        </div>
      </header>
      {/* pb-24: 우하단 플로팅 버튼이 본문 하단 버튼을 가리지 않게 */}
      <main className="w-full px-4 pt-5 pb-24 lg:px-6">
        {screen === 'my' && <MyDashboard />}
        {screen === 'part' && <PartOverview />}
        {screen === 'templates' && <TemplatesScreen />}
        {screen === 'settings' && <SettingsScreen />}
      </main>
      <FeedbackWidget />
    </div>
  )
}
