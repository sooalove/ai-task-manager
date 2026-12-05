import { useState } from 'react'
import { useAppStore } from './store/useAppStore'
import { LoginScreen } from './ui/LoginScreen'
import { MyDashboard } from './ui/screens/MyDashboard'
import { PartOverview } from './ui/screens/PartOverview'
import { TemplatesScreen } from './ui/screens/TemplatesScreen'
import { SettingsScreen } from './ui/screens/SettingsScreen'

const NAV = [
  ['my', '내 일정'],
  ['part', '파트 전체'],
  ['templates', '템플릿'],
  ['settings', '설정'],
] as const
type Screen = (typeof NAV)[number][0]

export default function App() {
  const store = useAppStore()
  const { data, loadError } = store
  const [screen, setScreen] = useState<Screen>('my')

  const me = data.members.find((m) => m.id === data.loggedInMemberId)
  const myPart = data.parts.find((p) => p.id === me?.partId)

  if (!me) return <LoginScreen />

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="flex flex-wrap items-center gap-3 border-b bg-white px-4 py-2">
        <h1 className="text-lg font-bold">파트 일정·리소스 관리</h1>
        <nav className="flex gap-1">
          {NAV.map(([key, label]) => (
            <button
              key={key}
              onClick={() => setScreen(key)}
              className={`rounded px-3 py-1 text-sm ${
                screen === key ? 'bg-blue-600 text-white' : 'hover:bg-gray-100'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <span className="text-gray-600">
            {myPart?.name} · 👤 {me.name}
            {me.role === 'LEADER' ? ' (파트장)' : ''}
          </span>
          <button
            className="rounded border px-2 py-1 hover:bg-gray-100"
            onClick={() => store.logout()}
          >
            로그아웃
          </button>
        </div>
      </header>
      {loadError && (
        <div className="border-b border-red-300 bg-red-50 px-4 py-2 text-sm text-red-800">
          저장된 데이터를 읽지 못했습니다. 변경 사항은 저장되지 않습니다 — 설정 화면에서 백업 JSON을
          가져오거나 데모 데이터로 초기화하세요.
        </div>
      )}
      <main className="p-4">
        {screen === 'my' && <MyDashboard />}
        {screen === 'part' && <PartOverview />}
        {screen === 'templates' && <TemplatesScreen />}
        {screen === 'settings' && <SettingsScreen />}
      </main>
    </div>
  )
}
