import { useState, type ReactNode } from 'react'
import type { CycleType } from '../../types'
import { CYCLE_TYPES } from '../../types'
import { partData, useAppStore } from '../../store/useAppStore'
import { CYCLE_LABEL } from '../format'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-lg border bg-white p-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  )
}

function NumberField({ label, value, step, min, onCommit }: {
  label: string; value: number; step: number; min: number; onCommit: (v: number) => void
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      {label}
      <input
        type="number" step={step} min={min} defaultValue={value} key={value}
        className="w-24 rounded border px-2 py-1 text-right"
        onBlur={(e) => {
          const v = Number(e.target.value)
          if (!Number.isNaN(v) && v !== value) onCommit(v)
        }}
      />
    </label>
  )
}

const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토']

export function SettingsScreen() {
  const store = useAppStore()
  const { part, members, settings } = partData(store.data)
  const [newPartName, setNewPartName] = useState('')
  const [newLeaderName, setNewLeaderName] = useState('')
  const [myPassword, setMyPassword] = useState('')
  const [newMemberName, setNewMemberName] = useState('')
  const [newMemberRole, setNewMemberRole] = useState<'LEADER' | 'MEMBER'>('MEMBER')
  const [newHoliday, setNewHoliday] = useState('')
  const [importText, setImportText] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  const me = store.data.members.find((m) => m.id === store.data.loggedInMemberId)

  if (!part) return <p className="text-sm text-gray-500">파트가 없습니다. 아래에서 새 파트를 만드세요.</p>

  const toggleWeekday = (d: number) => {
    const next = settings.workingWeekdays.includes(d)
      ? settings.workingWeekdays.filter((x) => x !== d)
      : [...settings.workingWeekdays, d].sort()
    store.updateSettings({ workingWeekdays: next })
  }
  const toggleCycle = (c: CycleType) => {
    const next = settings.enabledCycleTypes.includes(c)
      ? settings.enabledCycleTypes.filter((x) => x !== c)
      : [...settings.enabledCycleTypes, c]
    store.updateSettings({ enabledCycleTypes: next })
  }

  return (
    <div className="grid max-w-4xl grid-cols-1 gap-3 md:grid-cols-2">
      <Section title="파트 / 구성원">
        <label className="flex items-center justify-between gap-2 text-sm">
          파트 이름
          <input className="w-40 rounded border px-2 py-1" defaultValue={part.name} key={part.id}
            onBlur={(e) => e.target.value.trim() && store.renamePart(part.id, e.target.value.trim())} />
        </label>
        <div className="flex gap-2 text-sm">
          <input className="flex-1 rounded border px-2 py-1" placeholder="새 파트 이름"
            value={newPartName} onChange={(e) => setNewPartName(e.target.value)} />
          <input className="w-28 rounded border px-2 py-1" placeholder="파트장 이름"
            value={newLeaderName} onChange={(e) => setNewLeaderName(e.target.value)} />
          <button className="rounded border px-2 py-1 hover:bg-gray-100"
            onClick={() => {
              if (newPartName.trim() && newLeaderName.trim()) {
                store.addPart(newPartName.trim(), newLeaderName.trim())
                setNewPartName('')
                setNewLeaderName('')
                setNotice('파트를 만들었습니다. 로그아웃 후 새 파트장으로 로그인할 수 있습니다.')
              } else {
                setNotice('새 파트 이름과 파트장 이름을 모두 입력하세요.')
              }
            }}>
            파트 추가
          </button>
        </div>
        <hr />
        {members.map((m) => (
          <div key={m.id} className="flex items-center gap-2 text-sm">
            <span className="flex-1">👤 {m.name}{m.id === me?.id ? ' (나)' : ''}</span>
            <span className="text-xs text-gray-500">
              {m.role === 'LEADER' ? '파트장' : '파트원'}{m.passwordHash ? ' · 🔒' : ''}
            </span>
            {me?.role === 'LEADER' && m.id !== me.id && m.passwordHash && (
              <button className="text-xs text-blue-700 hover:underline"
                onClick={() => { void store.setPassword(m.id, null) }}>비밀번호 초기화</button>
            )}
            {m.id !== me?.id && (
              <button className="text-xs text-red-600 hover:underline"
                onClick={() => {
                  if (window.confirm(`${m.name}을(를) 제거할까요? 담당 TASK는 미배정으로 바뀝니다.`)) {
                    store.removeMember(m.id)
                  }
                }}>제거</button>
            )}
          </div>
        ))}
        <div className="flex gap-2 text-sm">
          <input className="flex-1 rounded border px-2 py-1" placeholder="이름"
            value={newMemberName} onChange={(e) => setNewMemberName(e.target.value)} />
          <select className="rounded border px-2 py-1" value={newMemberRole}
            onChange={(e) => setNewMemberRole(e.target.value as 'LEADER' | 'MEMBER')}>
            <option value="MEMBER">파트원</option>
            <option value="LEADER">파트장</option>
          </select>
          <button className="rounded border px-2 py-1 hover:bg-gray-100"
            onClick={() => { if (newMemberName.trim()) { store.addMember(newMemberName.trim(), newMemberRole); setNewMemberName('') } }}>
            추가
          </button>
        </div>
      </Section>

      <Section title="내 비밀번호">
        <p className="text-xs text-gray-500">
          로그인 시 사용할 비밀번호입니다. 이 브라우저에만 저장되는 간이 보호 장치입니다.
          {me?.passwordHash ? ' (현재 설정됨 🔒)' : ' (현재 미설정)'}
        </p>
        <label className="flex items-center justify-between gap-2 text-sm">
          새 비밀번호
          <input type="password" className="w-40 rounded border px-2 py-1"
            value={myPassword} onChange={(e) => setMyPassword(e.target.value)} />
        </label>
        <div className="flex gap-2">
          <button className="rounded border px-2 py-1 text-sm hover:bg-gray-100"
            onClick={() => {
              if (!me || !myPassword.trim()) { setNotice('비밀번호를 입력하세요.'); return }
              void store.setPassword(me.id, myPassword).then(() => {
                setMyPassword('')
                setNotice('비밀번호를 설정했습니다.')
              })
            }}>비밀번호 설정</button>
          {me?.passwordHash && (
            <button className="rounded border border-red-300 px-2 py-1 text-sm text-red-600 hover:bg-red-50"
              onClick={() => { void store.setPassword(me.id, null).then(() => setNotice('비밀번호를 제거했습니다.')) }}>
              비밀번호 제거
            </button>
          )}
        </div>
        {notice && <p className="text-xs text-blue-700">{notice}</p>}
      </Section>

      <Section title="근무 기준">
        <NumberField label="하루 표준 근무시간 (h)" value={settings.standardDailyHours} step={0.5} min={1}
          onCommit={(v) => store.updateSettings({ standardDailyHours: v })} />
        <NumberField label="과부하 경계 (h 초과 시 🔴)" value={settings.overloadThresholdHours} step={0.5} min={1}
          onCommit={(v) => store.updateSettings({ overloadThresholdHours: v })} />
        <NumberField label="여유 경계 (h 미만 시 🟡)" value={settings.idleThresholdHours} step={0.5} min={0}
          onCommit={(v) => store.updateSettings({ idleThresholdHours: v })} />
        <div className="flex items-center justify-between text-sm">
          영업일
          <div className="flex gap-1">
            {WEEKDAY_NAMES.map((name, d) => (
              <label key={d} className={`cursor-pointer rounded border px-1.5 py-0.5 text-xs ${settings.workingWeekdays.includes(d) ? 'bg-blue-600 text-white' : ''}`}>
                <input type="checkbox" className="hidden" checked={settings.workingWeekdays.includes(d)}
                  onChange={() => toggleWeekday(d)} />
                {name}
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1 text-sm">
          공휴일
          {settings.holidays.map((h) => (
            <div key={h} className="flex items-center gap-2 text-xs">
              <span>{h}</span>
              <button className="text-red-600 hover:underline"
                onClick={() => store.updateSettings({ holidays: settings.holidays.filter((x) => x !== h) })}>삭제</button>
            </div>
          ))}
          <div className="flex gap-2">
            <input type="date" className="rounded border px-2 py-1 text-xs"
              value={newHoliday} onChange={(e) => setNewHoliday(e.target.value)} />
            <button className="rounded border px-2 py-1 text-xs hover:bg-gray-100"
              onClick={() => {
                if (newHoliday && !settings.holidays.includes(newHoliday)) {
                  store.updateSettings({ holidays: [...settings.holidays, newHoliday].sort() })
                  setNewHoliday('')
                }
              }}>공휴일 추가</button>
          </div>
        </div>
      </Section>

      <Section title="공수 규칙">
        <label className="flex items-center justify-between gap-2 text-sm">
          공수 입력 단위 (h)
          <select className="rounded border px-2 py-1" value={settings.hourUnit}
            onChange={(e) => store.updateSettings({ hourUnit: Number(e.target.value) })}>
            <option value={0.5}>0.5</option>
            <option value={1}>1.0</option>
          </select>
        </label>
        <NumberField label="공수 편차 경보 임계치 (%)" value={Math.round(settings.varianceThresholdRatio * 100)}
          step={5} min={0}
          onCommit={(v) => store.updateSettings({ varianceThresholdRatio: v / 100 })} />
      </Section>

      <Section title="지연 판별">
        <NumberField label="마감 임박 기준 (D-일)" value={settings.dueSoonDays} step={1} min={0}
          onCommit={(v) => store.updateSettings({ dueSoonDays: v })} />
        <label className="flex items-center justify-between text-sm">
          진척 부진 판별 (경과 기간 비율 &gt; 진행률)
          <input type="checkbox" checked={settings.progressLagEnabled}
            onChange={(e) => store.updateSettings({ progressLagEnabled: e.target.checked })} />
        </label>
      </Section>

      <Section title="주기 / 템플릿">
        <div className="flex flex-wrap gap-1">
          {CYCLE_TYPES.map((c) => (
            <label key={c} className={`cursor-pointer rounded border px-1.5 py-0.5 text-xs ${settings.enabledCycleTypes.includes(c) ? 'bg-blue-600 text-white' : ''}`}>
              <input type="checkbox" className="hidden" checked={settings.enabledCycleTypes.includes(c)}
                onChange={() => toggleCycle(c)} />
              {CYCLE_LABEL[c]}
            </label>
          ))}
        </div>
        <p className="text-xs text-gray-500">다음 주기 생성 방식: 수동 (템플릿 화면의 [다음 주기 생성] 버튼) — 자동 생성은 2차 범위</p>
      </Section>

      <Section title="데이터 백업">
        <button className="rounded border px-2 py-1 text-sm hover:bg-gray-100"
          onClick={() => {
            navigator.clipboard.writeText(store.exportData())
              .then(() => setNotice('내보내기 JSON을 클립보드에 복사했습니다.'))
              .catch(() => setNotice('클립보드 복사에 실패했습니다. 아래 입력란을 활용하세요.'))
          }}>JSON 내보내기 (클립보드 복사)</button>
        <textarea className="rounded border px-2 py-1 text-xs" rows={3}
          placeholder="백업 JSON을 붙여넣고 [가져오기]"
          value={importText} onChange={(e) => setImportText(e.target.value)} />
        <div className="flex gap-2">
          <button className="rounded border px-2 py-1 text-sm hover:bg-gray-100"
            onClick={() => {
              const r = store.importData(importText)
              setNotice(r.ok ? '가져오기 완료.' : r.error)
              if (r.ok) setImportText('')
            }}>가져오기</button>
          <button className="rounded border border-red-300 px-2 py-1 text-sm text-red-600 hover:bg-red-50"
            onClick={() => {
              if (window.confirm('모든 데이터를 지우고 데모 데이터로 초기화할까요?')) {
                store.resetData()
                setNotice('데모 데이터로 초기화했습니다.')
              }
            }}>데모 데이터로 초기화</button>
        </div>
        {notice && <p className="text-xs text-blue-700">{notice}</p>}
      </Section>
    </div>
  )
}
