import { useRef, useState, type ReactNode } from 'react'
import type { CycleType } from '../../types'
import { CYCLE_TYPES } from '../../types'
import { partData, useAppStore } from '../../store/useAppStore'
import { CYCLE_LABEL } from '../format'
import { applyDrafts, buildExportRows, bulkHeaders, mergeChecklistTexts, parseBulkRows, usableFields, type BulkParseResult } from '../../domain/bulkImport'
import { newId } from '../../domain/uid'
import { MarkdownField } from '../markdown/MarkdownField'
import { isServerMode, serverAddMember, serverBackupNow, serverListBackups, serverSetEmployeeNo, serverSetPassword, type ServerBackup } from '../../data/backend'

type Note = { text: string; tone: 'ok' | 'error' } | null

function Notice({ note }: { note: Note }) {
  if (!note) return null
  return (
    <p role="status" className={`text-xs font-medium ${note.tone === 'error' ? 'text-risk-text' : 'text-load-ok-text'}`}>
      {note.tone === 'error' ? '⚠ ' : '✓ '}{note.text}
    </p>
  )
}

function Section({ title, children, locked }: { title: string; children: ReactNode; locked?: boolean }) {
  return (
    <section className="ui-card flex flex-col gap-3 p-4">
      <h3 className="border-b border-line pb-2.5 text-[13px] font-bold tracking-tight">
        {title}
        {locked && <span className="ml-2 text-[11px] font-medium text-ink-faint">🔒 파트장 전용</span>}
      </h3>
      {locked
        ? <fieldset disabled className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0 opacity-60">{children}</fieldset>
        : children}
    </section>
  )
}

function NumberField({ label, value, step, min, onCommit }: {
  label: string; value: number; step: number; min: number; onCommit: (v: number) => void
}) {
  const [saved, setSaved] = useState(false)
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span className="flex items-center gap-1.5">
        {label}
        {/* 숫자 필드는 포커스를 벗어날 때 저장된다 — 저장됐음을 눈으로 확인시켜 준다 */}
        {saved && <span role="status" className="text-[11px] font-medium text-load-ok-text">✓ 저장됨</span>}
      </span>
      <input
        type="number" step={step} min={min} defaultValue={value} key={value}
        className="field w-24 text-right"
        onFocus={() => setSaved(false)}
        onBlur={(e) => {
          const v = Number(e.target.value)
          if (!Number.isNaN(v) && v !== value) {
            onCommit(v)
            setSaved(true)
          }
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
  const [newMemberNo, setNewMemberNo] = useState('')
  const [newMemberRole, setNewMemberRole] = useState<'LEADER' | 'MEMBER'>('MEMBER')
  const [newHoliday, setNewHoliday] = useState('')
  const [importText, setImportText] = useState('')
  const [partNote, setPartNote] = useState<Note>(null)
  const [pwNote, setPwNote] = useState<Note>(null)
  const [backupNote, setBackupNote] = useState<Note>(null)
  const [backups, setBackups] = useState<ServerBackup[] | null>(null)

  const me = store.data.members.find((m) => m.id === store.data.loggedInMemberId)
  // 서버 모드: 비밀번호는 서버가 보관한다. 구성원에는 설정 여부(hasPassword)만 내려온다.
  const serverMode = isServerMode()
  // 공유 서버에서는 파트 운영(설정·구성원·초기화)이 파트장 전용 — 서버 인가와 짝을 이루는 UI 가드
  const canManage = !serverMode || me?.role === 'LEADER'
  const hasPw = (m?: { passwordHash?: string; hasPassword?: boolean }) =>
    Boolean(serverMode ? m?.hasPassword : m?.passwordHash)
  const changePassword = (memberId: string, password: string | null) =>
    serverMode ? serverSetPassword(memberId, password).then(() => undefined) : store.setPassword(memberId, password)

  // 아래 세 가지는 서버 모드면 서버가, 단독 모드면 스토어가 같은 규칙으로 처리한다
  const setEmployeeNo = async (memberId: string, employeeNo: string) => {
    if (serverMode) { await serverSetEmployeeNo(memberId, employeeNo); return }
    const r = store.setEmployeeNo(memberId, employeeNo)
    if (!r.ok) throw new Error(r.error)
  }
  const resetPassword = async (memberId: string) => {
    if (serverMode) { await serverSetPassword(memberId, null); return }
    const r = await store.resetPasswordToInitial(memberId)
    if (!r.ok) throw new Error(r.error)
  }
  const addMember = () => {
    const name = newMemberName.trim()
    const no = newMemberNo.trim()
    const done = (text: string) => { setNewMemberName(''); setNewMemberNo(''); setPartNote({ text, tone: 'ok' }) }
    if (serverMode) {
      void serverAddMember({ name, employeeNo: no, role: newMemberRole })
        .then((r) => done(`${name} 추가 — 초기 비밀번호는 ${r.initialPassword} 입니다.`))
        .catch((e: unknown) => setPartNote({ text: e instanceof Error ? e.message : String(e), tone: 'error' }))
      return
    }
    const r = store.addMember(name, newMemberRole, no)
    if (!r.ok) { setPartNote({ text: r.error, tone: 'error' }); return }
    done(`${name} 추가 — 초기 비밀번호는 ${no}1234! 입니다.`)
  }

  if (!part) return <p className="text-sm text-ink-soft">파트가 없습니다. 아래에서 새 파트를 만드세요.</p>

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
    <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
      <Section title="파트 / 구성원">
        <label className="flex items-center justify-between gap-2 text-sm">
          파트 이름
          <input className="field w-40" defaultValue={part.name} key={part.id}
            onBlur={(e) => e.target.value.trim() && store.renamePart(part.id, e.target.value.trim())} />
        </label>
        {!serverMode && (
        <div className="flex gap-2 text-sm">
          <input className="field min-w-0 flex-1" placeholder="새 파트 이름"
            value={newPartName} onChange={(e) => setNewPartName(e.target.value)} />
          <input className="field w-28" placeholder="파트장 이름"
            value={newLeaderName} onChange={(e) => setNewLeaderName(e.target.value)} />
          <button className="btn btn-ghost shrink-0"
            onClick={() => {
              if (newPartName.trim() && newLeaderName.trim()) {
                store.addPart(newPartName.trim(), newLeaderName.trim())
                setNewPartName('')
                setNewLeaderName('')
                setPartNote({ text: '파트를 만들었습니다. 로그아웃 후 새 파트장으로 로그인할 수 있습니다.', tone: 'ok' })
              } else {
                setPartNote({ text: '새 파트 이름과 파트장 이름을 모두 입력하세요.', tone: 'error' })
              }
            }}>
            파트 추가
          </button>
        </div>
        )}
        <hr className="border-line" />
        {members.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate font-medium">
              👤 {m.name}{m.id === me?.id ? ' (나)' : ''}
              <span className="ml-1.5 font-mono text-xs text-ink-faint">
                {m.employeeNo ?? '사번 미등록'}
              </span>
            </span>
            <span className="text-xs text-ink-faint">
              {m.role === 'LEADER' ? '파트장' : '파트원'}
              {hasPw(m) ? (m.mustChangePassword ? ' · 🔑 초기 비밀번호' : ' · 🔒') : ''}
            </span>
            {me?.role === 'LEADER' && m.id !== me.id && (
              <>
                {!m.employeeNo && (
                  <button className="text-xs font-medium text-risk-text underline-offset-2 hover:underline"
                    onClick={() => {
                      const no = window.prompt(`${m.name}의 사번을 입력하세요 (숫자 6자리)`)
                      if (!no) return
                      void setEmployeeNo(m.id, no)
                        .then(() => setPartNote({ text: `${m.name}의 사번을 등록했습니다. 초기 비밀번호는 ${no}1234! 입니다.`, tone: 'ok' }))
                        .catch((e: unknown) => setPartNote({ text: e instanceof Error ? e.message : String(e), tone: 'error' }))
                    }}>사번 등록</button>
                )}
                <button className="text-xs font-medium text-doing-text underline-offset-2 hover:underline"
                  onClick={() => {
                    if (!m.employeeNo) { setPartNote({ text: '사번을 먼저 등록하세요.', tone: 'error' }); return }
                    if (!window.confirm(`${m.name}의 비밀번호를 초기값(${m.employeeNo}1234!)으로 되돌릴까요? 기존 로그인은 해제됩니다.`)) return
                    void resetPassword(m.id)
                      .then(() => setPartNote({ text: `${m.name}의 비밀번호를 ${m.employeeNo}1234! 로 초기화했습니다. 첫 로그인에서 변경하게 됩니다.`, tone: 'ok' }))
                      .catch((e: unknown) => setPartNote({ text: e instanceof Error ? e.message : String(e), tone: 'error' }))
                  }}>비밀번호 초기화</button>
              </>
            )}
            {canManage && m.id !== me?.id && (
              <button className="text-xs font-medium text-risk-text underline-offset-2 hover:underline"
                onClick={() => {
                  if (window.confirm(`${m.name}을(를) 제거할까요? 담당 TASK는 미배정으로 바뀝니다.`)) {
                    store.removeMember(m.id)
                  }
                }}>제거</button>
            )}
          </div>
        ))}
        {canManage && (
        <div className="flex flex-wrap gap-2 text-sm">
          <input className="field min-w-0 flex-1" placeholder="이름" aria-label="새 구성원 이름"
            value={newMemberName} onChange={(e) => setNewMemberName(e.target.value)} />
          <input className="field w-28" placeholder="사번 6자리" aria-label="새 구성원 사번"
            inputMode="numeric" maxLength={6}
            value={newMemberNo} onChange={(e) => setNewMemberNo(e.target.value.replace(/\D/g, ''))} />
          <select className="field" value={newMemberRole} aria-label="새 구성원 역할"
            onChange={(e) => setNewMemberRole(e.target.value as 'LEADER' | 'MEMBER')}>
            <option value="MEMBER">파트원</option>
            <option value="LEADER">파트장</option>
          </select>
          <button className="btn btn-ghost shrink-0" onClick={addMember}>추가</button>
        </div>
        )}
        {canManage && (
        <p className="text-xs leading-5 text-ink-faint">
          추가하면 초기 비밀번호가 <b>사번1234!</b> 로 자동 설정됩니다. 본인이 첫 로그인에서 반드시 바꾸게 됩니다.
        </p>
        )}
        <Notice note={partNote} />
      </Section>

      <Section title="내 비밀번호">
        <p className="text-xs leading-5 text-ink-faint">
          로그인 시 사용할 비밀번호입니다. 이 브라우저에만 저장되는 간이 보호 장치입니다.
          {hasPw(me) ? ' (현재 설정됨 🔒)' : ' (현재 미설정)'}
        </p>
        <label className="flex items-center justify-between gap-2 text-sm">
          새 비밀번호
          <input type="password" className="field w-40"
            value={myPassword} onChange={(e) => setMyPassword(e.target.value)} />
        </label>
        <div className="flex gap-2">
          <button className="btn btn-ghost"
            onClick={() => {
              if (!me || !myPassword.trim()) { setPwNote({ text: '비밀번호를 입력하세요.', tone: 'error' }); return }
              void changePassword(me.id, myPassword).then(() => {
                setMyPassword('')
                setPwNote({ text: '비밀번호를 설정했습니다.', tone: 'ok' })
              })
            }}>비밀번호 설정</button>
          {me && hasPw(me) && !serverMode && (
            <button className="btn btn-danger"
              onClick={() => { void changePassword(me.id, null).then(() => setPwNote({ text: '비밀번호를 제거했습니다.', tone: 'ok' })) }}>
              비밀번호 제거
            </button>
          )}
        </div>
        <Notice note={pwNote} />
      </Section>

      <Section title="근무 기준" locked={!canManage}>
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
              <label key={d} className={`chip px-2 ${settings.workingWeekdays.includes(d) ? 'chip-on' : ''}`}>
                <input type="checkbox" className="hidden" checked={settings.workingWeekdays.includes(d)}
                  onChange={() => toggleWeekday(d)} />
                {name}
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1.5 text-sm">
          공휴일
          {settings.holidays.map((h) => (
            <div key={h} className="flex items-center gap-2 text-xs">
              <span className="text-ink-soft">{h}</span>
              <button className="font-medium text-risk-text underline-offset-2 hover:underline"
                onClick={() => store.updateSettings({ holidays: settings.holidays.filter((x) => x !== h) })}>삭제</button>
            </div>
          ))}
          <div className="flex gap-2">
            <input type="date" className="field text-xs"
              value={newHoliday} onChange={(e) => setNewHoliday(e.target.value)} />
            <button className="btn btn-ghost px-2 py-1 text-xs"
              onClick={() => {
                if (newHoliday && !settings.holidays.includes(newHoliday)) {
                  store.updateSettings({ holidays: [...settings.holidays, newHoliday].sort() })
                  setNewHoliday('')
                }
              }}>공휴일 추가</button>
          </div>
        </div>
      </Section>

      <Section title="공수 규칙" locked={!canManage}>
        <label className="flex items-center justify-between gap-2 text-sm">
          공수 입력 단위 (h)
          <select className="field" value={settings.hourUnit}
            onChange={(e) => store.updateSettings({ hourUnit: Number(e.target.value) })}>
            <option value={0.5}>0.5</option>
            <option value={1}>1.0</option>
          </select>
        </label>
        <NumberField label="공수 편차 경보 임계치 (%)" value={Math.round(settings.varianceThresholdRatio * 100)}
          step={5} min={0}
          onCommit={(v) => store.updateSettings({ varianceThresholdRatio: v / 100 })} />
      </Section>

      <Section title="지연 판별" locked={!canManage}>
        <NumberField label="지연 임박 기준 (D-일)" value={settings.dueSoonDays} step={1} min={0}
          onCommit={(v) => store.updateSettings({ dueSoonDays: v })} />
        <label className="flex items-center justify-between text-sm">
          진척 부진 판별 (경과 기간 비율 &gt; 진행률)
          <input type="checkbox" checked={settings.progressLagEnabled}
            onChange={(e) => store.updateSettings({ progressLagEnabled: e.target.checked })} />
        </label>
      </Section>

      <Section title="주기 / 템플릿" locked={!canManage}>
        <div className="flex flex-wrap gap-1">
          {CYCLE_TYPES.map((c) => (
            <label key={c} className={`chip ${settings.enabledCycleTypes.includes(c) ? 'chip-on' : ''}`}>
              <input type="checkbox" className="hidden" checked={settings.enabledCycleTypes.includes(c)}
                onChange={() => toggleCycle(c)} />
              {CYCLE_LABEL[c]}
            </label>
          ))}
        </div>
        <p className="text-xs leading-5 text-ink-faint">다음 주기 생성 방식: 수동 (템플릿 화면의 [다음 주기 생성] 버튼) — 자동 생성은 2차 범위</p>
      </Section>

      <Section title="신규 TASK 기본 양식" locked={!canManage}>
        <p className="text-xs leading-5 text-ink-faint">
          새 TASK를 만들 때 <b>상세 내용</b>에 기본으로 채워지는 마크다운 양식입니다. 비워 두면 빈칸으로 시작합니다.
        </p>
        <MarkdownField
          name="TASK 기본 양식"
          value={settings.taskDescriptionTemplate ?? ''}
          onChange={(v) => store.updateSettings({ taskDescriptionTemplate: v || undefined })}
          initialPreview={Boolean(settings.taskDescriptionTemplate?.trim())}
          rows={8}
          placeholder={'예:\n# 배경\n\n# 할 일\n\n# 확인 사항'}
        />
      </Section>

      <CustomFieldsSection />

      <BulkImportSection />

      <Section title="데이터 백업">
        <button className="btn btn-ghost self-start"
          onClick={() => {
            navigator.clipboard.writeText(store.exportData())
              .then(() => setBackupNote({ text: '내보내기 JSON을 클립보드에 복사했습니다.', tone: 'ok' }))
              .catch(() => setBackupNote({ text: '클립보드 복사에 실패했습니다. 아래 입력란을 활용하세요.', tone: 'error' }))
          }}>JSON 내보내기 (클립보드 복사)</button>
        {!canManage && (
          <p className="text-xs text-ink-faint">가져오기·초기화는 파트장만 할 수 있습니다.</p>
        )}
        {canManage && <>
        <p className="text-xs leading-5 text-ink-faint">
          가져오기는 <b>업무 데이터만 병합</b>합니다 — 구성원·비밀번호·파트는 그대로 두고,
          담당자는 이름으로 연결하며(못 찾으면 미배정), 같은 id는 갱신됩니다.
        </p>
        <textarea className="field text-xs" rows={3}
          placeholder="백업 JSON을 붙여넣고 [가져오기]"
          value={importText} onChange={(e) => setImportText(e.target.value)} />
        <div className="flex gap-2">
          <button className="btn btn-ghost"
            onClick={() => {
              const r = store.importData(importText)
              setBackupNote(r.ok ? { text: '가져오기 완료.', tone: 'ok' } : { text: r.error, tone: 'error' })
              if (r.ok) setImportText('')
            }}>가져오기</button>
          <button className="btn btn-danger"
            onClick={() => {
              if (window.confirm('모든 데이터를 지우고 데모 데이터로 초기화할까요?')) {
                store.resetData()
                setBackupNote({ text: '데모 데이터로 초기화했습니다.', tone: 'ok' })
              }
            }}>데모 데이터로 초기화</button>
        </div>
        {serverMode && <>
        <hr className="border-line" />
        <span className="field-label">서버 백업 (data/backups)</span>
        <p className="text-xs leading-5 text-ink-faint">
          서버 DB 전체 스냅샷. 파일명 라벨로 구분합니다 — <b>manual-</b> 수동 ·
          <b> startup-</b> 기동 전 자동 · <b>daily-</b> 24시간 자동 · app- 이전 형식.
        </p>
        <div className="flex gap-2">
          <button className="btn btn-ghost"
            onClick={() => {
              void serverBackupNow()
                .then((r) => {
                  setBackupNote({ text: `백업 저장됨: ${r.file}`, tone: 'ok' })
                  return serverListBackups().then((l) => setBackups(l.backups))
                })
                .catch((e: unknown) => setBackupNote({ text: e instanceof Error ? e.message : String(e), tone: 'error' }))
            }}>💾 지금 서버 백업</button>
          <button className="btn btn-ghost"
            onClick={() => {
              void serverListBackups()
                .then((l) => setBackups(l.backups))
                .catch((e: unknown) => setBackupNote({ text: e instanceof Error ? e.message : String(e), tone: 'error' }))
            }}>백업 목록 보기</button>
        </div>
        {backups && (
          <div className="flex flex-col gap-1 text-xs">
            {backups.length === 0 && <p className="text-ink-faint">백업 파일이 아직 없습니다.</p>}
            {backups.slice(0, 12).map((b) => (
              <div key={b.name} className="flex items-center gap-2">
                <span className={`chip px-1.5 text-[10px] ${b.kind === '수동' ? 'chip-on' : ''}`}>{b.kind}</span>
                <span className="min-w-0 flex-1 truncate font-mono">{b.name}</span>
                <span className="shrink-0 text-ink-faint">{Math.max(1, Math.round(b.size / 1024))}KB</span>
              </div>
            ))}
            {backups.length > 12 && <p className="text-ink-faint">… 외 {backups.length - 12}개 (서버 data/backups 폴더)</p>}
          </div>
        )}
        </>}
        </>}
        <Notice note={backupNote} />
      </Section>
    </div>
  )
}

type CustomFieldDraft = {
  id?: string
  name: string
  isHeader: boolean
  options: { id?: string; label: string }[]
}

function CustomFieldsSection() {
  const store = useAppStore()
  const { settings } = partData(store.data)
  const fields = settings.customFields ?? []
  const [draft, setDraft] = useState<CustomFieldDraft | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)

  const save = () => {
    if (!draft) return
    const r = store.saveCustomField(draft)
    if (!r.ok) { setFieldError(r.error); return }
    setDraft(null)
    setFieldError(null)
  }

  return (
    <Section title="TASK 속성">
      <p className="text-xs leading-5 text-ink-faint">
        TASK에 붙일 선택형 속성을 정의합니다. <b>구분 기준</b>으로 지정하면 제목 앞에 배지로 표시되고 TASK별 탭에서 정렬 기준이 됩니다.
      </p>
      {fields.map((f) => (
        <div key={f.id} className="flex items-start gap-2 text-sm">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <span className="font-medium">{f.name}</span>
            {f.isHeader && <span className="chip chip-on text-[10px]">구분 기준</span>}
            {f.options.map((o) => <span key={o.id} className="chip text-[11px]">{o.label}</span>)}
          </div>
          <button className="text-xs font-medium text-doing-text underline-offset-2 hover:underline"
            onClick={() => {
              setDraft({ id: f.id, name: f.name, isHeader: f.isHeader, options: f.options.map((o) => ({ ...o })) })
              setFieldError(null)
            }}>편집</button>
          <button className="text-xs font-medium text-risk-text underline-offset-2 hover:underline"
            onClick={() => {
              if (window.confirm(`'${f.name}' 속성을 삭제할까요? TASK에 지정된 값도 함께 지워집니다.`)) {
                store.deleteCustomField(f.id)
              }
            }}>삭제</button>
        </div>
      ))}
      {fields.length === 0 && !draft && <p className="text-xs text-ink-faint">아직 정의한 속성이 없습니다.</p>}
      {draft ? (
        <div className="flex flex-col gap-2 rounded-lg border border-line p-2.5">
          <input className="field" placeholder="속성 이름 (예: 업무구분)" aria-label="속성 이름"
            value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.isHeader}
              onChange={(e) => setDraft({ ...draft, isHeader: e.target.checked })} />
            TASK 구분 기준 (제목 앞 배지 표시 · 정렬 기준)
          </label>
          <span className="field-label">세부 항목</span>
          {draft.options.map((o, i) => (
            <div key={o.id ?? `new-${i}`} className="flex gap-2">
              <input className="field flex-1 py-1" aria-label={`세부 항목 ${i + 1}`} placeholder="항목 이름"
                value={o.label}
                onChange={(e) => setDraft({
                  ...draft,
                  options: draft.options.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)),
                })} />
              <button type="button" className="btn btn-ghost px-2 py-1" aria-label={`세부 항목 ${i + 1} 삭제`}
                onClick={() => setDraft({ ...draft, options: draft.options.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          <button type="button" className="btn btn-ghost self-start px-2 py-1 text-xs"
            onClick={() => setDraft({ ...draft, options: [...draft.options, { label: '' }] })}>+ 세부 항목</button>
          {fieldError && <p className="text-xs font-medium text-risk-text">{fieldError}</p>}
          <div className="flex gap-2">
            <button className="btn btn-primary" onClick={save}>속성 저장</button>
            <button className="btn btn-ghost" onClick={() => { setDraft(null); setFieldError(null) }}>취소</button>
          </div>
        </div>
      ) : (
        <button className="btn btn-ghost self-start"
          onClick={() => { setDraft({ name: '', isHeader: true, options: [{ label: '' }] }); setFieldError(null) }}>
          + 속성 추가
        </button>
      )}
    </Section>
  )
}

/** 엑셀 대량 등록 — 양식 내려받기 → 채워서 업로드 → 검증 미리보기 → 일괄 생성 */
function BulkImportSection() {
  const store = useAppStore()
  const { members, settings } = partData(store.data)
  const partTasks = store.data.tasks.filter((t) => t.partId === store.data.currentPartId)
  // 양식·내려받기·업로드가 모두 같은 열 정의를 쓴다 (TASK 속성 포함)
  const ctx = { members, cycleLabels: CYCLE_LABEL, customFields: settings.customFields }
  const headers = bulkHeaders(settings.customFields)
  const [preview, setPreview] = useState<BulkParseResult | null>(null)
  const [note, setNote] = useState<Note>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const downloadTemplate = async () => {
    const XLSX = await import('xlsx') // 쓸 때만 로드 — 초기 번들을 무겁게 하지 않는다
    const sample = members[0]?.name ?? '홍길동'
    const fieldSamples = Object.fromEntries(
      usableFields(ctx).map((f) => [f.name, f.options[0]?.label ?? '']))
    const input = XLSX.utils.json_to_sheet([
      { 제목: '월 결산', 담당자: '', 시작일: '2026-12-14', 마감일: '2026-12-18', 예상공수: 8, 업무주기: '매월', ...fieldSamples, 상위TASK제목: '', 체크리스트: '', 상세내용: '하위가 이 제목을 상위TASK제목에 적으면 묶입니다' },
      { 제목: '정산서 작성', 담당자: sample, 시작일: '2026-12-14', 마감일: '2026-12-16', 예상공수: 4, 업무주기: '매월', ...fieldSamples, 상위TASK제목: '월 결산', 체크리스트: '전표 마감; 정산서 초안', 상세내용: '# 참고\n- 마크다운 지원' },
    ], { header: headers })
    input['!cols'] = headers.map((h) => ({ wch: h === '제목' ? 22 : h === '체크리스트' ? 28 : h === '상세내용' ? 36 : 12 }))
    const guide = XLSX.utils.aoa_to_sheet([
      ['항목', '작성 방법'],
      ['제목', '필수. 파트 안에서 알아볼 수 있는 이름'],
      ['담당자', '구성원 이름 또는 사번 6자리. 비우면 미배정 (하위 TASK는 필수)'],
      ['시작일/마감일', 'YYYY-MM-DD. 마감일을 비우면 시작일과 같게'],
      ['예상공수', '숫자(h). 비우면 1'],
      ['업무주기', Object.values(CYCLE_LABEL).join(' / ') + ' — 비우면 단일'],
      ['상위TASK제목', '같은 파일 안 다른 행의 제목을 적으면 그 TASK의 하위로 등록'],
      ['체크리스트', '세미콜론(;)으로 구분'],
      ['상세내용', '마크다운 지원'],
      ['TASK ID', '(현재 TASK 내려받기 파일에만) 있으면 그 TASK를 갱신, 비우면 신규 등록'],
      ...usableFields(ctx).map((f) => [f.name, `TASK 속성 — ${f.options.map((o) => o.label).join(' / ')} 중 하나 (비우면 없음)`]),
      [],
      ['구성원', members.map((m) => m.name).join(', ')],
    ])
    guide['!cols'] = [{ wch: 14 }, { wch: 70 }]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, input, '입력')
    XLSX.utils.book_append_sheet(wb, guide, '작성 안내')
    XLSX.writeFile(wb, 'TASK_대량등록_양식.xlsx', { compression: true })
  }

  const downloadTasks = async () => {
    const XLSX = await import('xlsx')
    const rows = buildExportRows(partTasks, ctx)
    const exportHeaders = ['TASK ID', ...headers]
    const ws = XLSX.utils.json_to_sheet(rows, { header: exportHeaders })
    ws['!cols'] = exportHeaders.map((h) => ({
      wch: h === 'TASK ID' ? 30 : h === '제목' ? 22 : h === '체크리스트' ? 28 : h === '상세내용' ? 36 : 12,
    }))
    const note = XLSX.utils.aoa_to_sheet([
      ['이 파일은 현재 TASK 목록입니다.'],
      ['수정해서 다시 업로드하면 TASK ID 기준으로 기존 TASK가 갱신됩니다 (새로 생기지 않음).'],
      ['TASK ID 칸을 비우면 그 행은 신규로 등록됩니다. ID는 수정하지 마세요.'],
      ['체크리스트는 문구가 같으면 완료 체크가 유지됩니다.'],
    ])
    note['!cols'] = [{ wch: 80 }]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '입력')
    XLSX.utils.book_append_sheet(wb, note, '안내')
    XLSX.writeFile(wb, `TASK_목록_${new Date().toISOString().slice(0, 10)}.xlsx`, { compression: true })
  }

  const handleFile = async (file: File) => {
    try {
      const XLSX = await import('xlsx')
      const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true })
      const ws = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' })
      setNote(null)
      setPreview(parseBulkRows(rows, ctx))
    } catch {
      setPreview(null)
      setNote({ text: '파일을 읽지 못했습니다. 내려받은 양식(.xlsx)에 입력했는지 확인하세요.', tone: 'error' })
    }
  }

  const register = () => {
    if (!preview) return
    const { created, updated, failures } = applyDrafts(preview.drafts, {
      existingIds: new Set(partTasks.map((t) => t.id)),
      create: (input) =>
        store.createTask({
          ...input,
          checklist: input.checklist.map((c) => ({ id: newId(), text: c.text, done: false })),
        }),
      // 갱신 — 내려받은 행의 TASK ID 기준. 체크리스트는 문구가 같으면 완료 체크 유지
      update: (id, d) => {
        const t = partTasks.find((x) => x.id === id)
        if (!t) return { ok: false as const, error: 'TASK를 찾을 수 없습니다.' }
        return store.updateTask(id, {
          title: d.title, assigneeId: d.assigneeId,
          startDate: d.startDate, endDate: d.endDate,
          estimatedHours: d.estimatedHours, cycleType: d.cycleType,
          description: d.description,
          customFields: d.customFields,
          checklist: mergeChecklistTexts(t.checklist, d.checklist, newId),
        })
      },
    })
    setPreview(null)
    if (fileRef.current) fileRef.current.value = ''
    const done = [created > 0 && `${created}건 등록`, updated > 0 && `${updated}건 갱신`]
      .filter(Boolean).join(' · ') || '반영할 변경 없음'
    setNote(failures.length === 0
      ? { text: `${done} 완료.`, tone: 'ok' }
      : { text: `${done} · ${failures.length}건 실패 — ${failures.map((f) => `${f.rowNo}행: ${f.message}`).join(' / ')}`, tone: 'error' })
  }

  return (
    <Section title="엑셀 대량 등록">
      <p className="text-xs leading-5 text-ink-faint">
        양식을 내려받아 채운 뒤 업로드하면 TASK를 한 번에 등록합니다.
        상위TASK제목 열로 상위·하위도 묶을 수 있습니다.
      </p>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-ghost" onClick={() => void downloadTemplate()}>
          📥 빈 양식 내려받기
        </button>
        <button className="btn btn-ghost" onClick={() => void downloadTasks()}>
          📤 현재 TASK 엑셀 내려받기
        </button>
      </div>
      <p className="text-xs leading-5 text-ink-faint">
        내려받은 TASK 파일을 수정해 다시 올리면 <b>TASK ID 기준으로 갱신</b>됩니다 — 중복 등록되지 않습니다.
      </p>
      <input
        ref={fileRef}
        type="file"
        accept=".xlsx"
        aria-label="엑셀 파일 선택"
        className="text-xs"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFile(f) }}
      />
      {preview && (
        <div className="flex flex-col gap-2 rounded-ctl border border-line bg-sunken/50 p-3 text-xs">
          <p className="m-0 font-semibold">
            신규 {preview.drafts.filter((d) => !d.taskId).length}건
            · 갱신 {preview.drafts.filter((d) => d.taskId).length}건
            {preview.errors.length > 0 && <span className="text-risk-text"> · 오류 {preview.errors.length}건 (해당 행은 건너뜁니다)</span>}
          </p>
          {preview.errors.map((e) => (
            <p key={`e${e.rowNo}-${e.message}`} className="m-0 text-risk-text">⚠ {e.rowNo}행: {e.message}</p>
          ))}
          {preview.warnings.map((w) => (
            <p key={`w${w.rowNo}-${w.message}`} className="m-0 text-ink-soft">· {w.rowNo}행: {w.message}</p>
          ))}
          <div className="flex gap-2">
            <button className="btn btn-primary px-3 py-1" disabled={preview.drafts.length === 0} onClick={register}>
              {preview.drafts.length}건 반영
            </button>
            <button className="btn btn-ghost px-3 py-1"
              onClick={() => { setPreview(null); if (fileRef.current) fileRef.current.value = '' }}>취소</button>
          </div>
        </div>
      )}
      <Notice note={note} />
    </Section>
  )
}
