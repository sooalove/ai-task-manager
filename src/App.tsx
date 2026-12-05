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

function RecoveryScreen() {
  const store = useAppStore()
  const [importText, setImportText] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-gray-50 p-4 text-gray-900">
      <h1 className="text-xl font-bold">파트 일정·리소스 관리</h1>
      <div className="flex w-full max-w-md flex-col gap-3 rounded-lg border border-red-300 bg-red-50 p-4 text-sm">
        <p className="font-medium text-red-800">
          저장된 데이터를 읽지 못했습니다. 백업 JSON을 붙여넣어 복구하거나, 데모 데이터로 초기화하세요.
        </p>
        <textarea
          className="rounded border bg-white px-2 py-1 text-xs"
          rows={4}
          placeholder="백업 JSON 붙여넣기"
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
        />
        <div className="flex gap-2">
          <button
            className="rounded border bg-white px-3 py-1 hover:bg-gray-100"
            onClick={() => {
              const r = store.importData(importText)
              if (!r.ok) setNotice(r.error)
            }}
          >가져오기</button>
          <button
            className="rounded border border-red-400 bg-white px-3 py-1 text-red-700 hover:bg-red-100"
            onClick={() => {
              if (window.confirm('저장된 내용을 버리고 데모 데이터로 초기화할까요?')) store.resetData()
            }}
          >데모 데이터로 초기화</button>
        </div>
        {notice && <p className="text-xs text-red-700">{notice}</p>}
      </div>
    </div>
  )
}

export default function App() {
  const store = useAppStore()
  const { data, loadError } = store
  const [screen, setScreen] = useState<Screen>('my')

  const me = data.members.find((m) => m.id === data.loggedInMemberId)
  const myPart = data.parts.find((p) => p.id === me?.partId)

  if (loadError) return <RecoveryScreen /> // 손상 복구는 로그인 게이트보다 먼저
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
      <main className="p-4">
        {screen === 'my' && <MyDashboard />}
        {screen === 'part' && <PartOverview />}
        {screen === 'templates' && <TemplatesScreen />}
        {screen === 'settings' && <SettingsScreen />}
      </main>
    </div>
  )
}
