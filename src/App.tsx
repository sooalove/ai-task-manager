import { useState } from 'react'
import { useAppStore } from './store/useAppStore'
import { BrandMark } from './ui/components/BrandMark'
import { MyDashboard } from './ui/screens/MyDashboard'
import { PartOverview } from './ui/screens/PartOverview'
import { TemplatesScreen } from './ui/screens/TemplatesScreen'
import { SettingsScreen } from './ui/screens/SettingsScreen'
import { AssistantWidget } from './assistant/AssistantWidget'
import { FeedbackWidget } from './ui/feedback/FeedbackWidget'
import { resetSessionView } from './ui/usePeriod'

const NAV = [
  ['my', '내 일정'],
  ['part', '파트 전체'],
  ['templates', '업무 프로세스 템플릿'],
  ['settings', '설정'],
] as const
type Screen = (typeof NAV)[number][0]

export default function App() {
  const store = useAppStore()
  const { data } = store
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

  // 로그인은 Bootstrap(서버 로그인)이 맡는다 — 여기서는 전환 순간만 비운다
  if (!me) return null

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-line bg-surface/90 backdrop-blur">
        <div className="flex w-full flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 lg:px-6">
          <div className="flex items-center gap-2.5">
            <BrandMark size={34} />
            <div className="flex items-baseline gap-2">
              <h1 className="font-brand text-[26px] font-extrabold leading-none tracking-[-0.02em]">
                합<span className="text-[16px] font-bold text-ink-soft">(HAP)</span>
              </h1>
              <span className="hidden text-sm leading-none text-ink-soft lg:inline">사람 사이의 합. 일정의 합계. 힘을 합치다.</span>
            </div>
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
            <FeedbackWidget />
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
      <AssistantWidget />
    </div>
  )
}
