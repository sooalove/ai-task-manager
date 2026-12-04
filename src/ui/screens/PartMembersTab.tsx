import { useState } from 'react'
import type { ID, Member } from '../../types'
import { buildTaskViews, flattenViews, hasEffortVariance } from '../../domain/progress'
import { isAtRisk } from '../../domain/risk'
import { memberDayLoads, weeklySummary, type DayLoad, type LoadStatus } from '../../domain/workload'
import { partData, useAppStore } from '../../store/useAppStore'
import { Badge } from '../components/Badge'
import { Modal } from '../components/Modal'
import { TaskBar } from '../components/TaskBar'
import { WeekBar } from '../components/WeekBar'
import { CompleteDialog, TaskModal, type TaskModalState } from '../TaskModal'
import { fmtH, todayISO } from '../format'
import { useWeek } from '../useWeek'

const LOAD_BG: Record<LoadStatus, string> = {
  OVERLOAD: 'bg-red-100 text-red-700',
  OK: 'bg-green-100 text-green-700',
  IDLE: 'bg-yellow-50 text-yellow-800',
}
const LOAD_ICON: Record<LoadStatus, string> = { OVERLOAD: '🔴', OK: '🟢', IDLE: '🟡' }
const LOAD_NAME: Record<LoadStatus, string> = { OVERLOAD: '과부하', OK: '적정', IDLE: '여유' }

type Filter = 'ALL' | 'OVERLOAD' | 'IDLE' | 'RISK'

function CapacityDialog({ member, date, onClose }: { member: Member; date: string; onClose: () => void }) {
  const store = useAppStore()
  const { settings, overrides } = partData(store.data)
  const current = overrides.find((o) => o.memberId === member.id && o.date === date)
  const [custom, setCustom] = useState(current?.availableHours ?? settings.standardDailyHours)
  const apply = (hours: number, label: '연차' | '반차' | '기타') => {
    store.setCapacity(member.id, date, hours, label)
    onClose()
  }
  return (
    <Modal title={`${member.name} · ${date} 가용 시간`} onClose={onClose}>
      <div className="flex flex-col gap-2 text-sm">
        {current && <p className="text-xs text-gray-500">현재: {current.label} ({fmtH(current.availableHours)})</p>}
        <div className="flex gap-2">
          <button className="flex-1 rounded border px-2 py-1 hover:bg-gray-100" onClick={() => apply(0, '연차')}>연차 (0h)</button>
          <button className="flex-1 rounded border px-2 py-1 hover:bg-gray-100"
            onClick={() => apply(settings.standardDailyHours / 2, '반차')}>반차 ({fmtH(settings.standardDailyHours / 2)})</button>
        </div>
        <div className="flex items-center gap-2">
          <input type="number" step={0.5} min={0} className="w-24 rounded border px-2 py-1"
            value={custom} onChange={(e) => setCustom(Number(e.target.value))} />
          <button className="rounded border px-2 py-1 hover:bg-gray-100" onClick={() => apply(custom, '기타')}>직접 지정</button>
          {current && (
            <button className="ml-auto rounded border border-red-300 px-2 py-1 text-red-600 hover:bg-red-50"
              onClick={() => { store.clearCapacity(member.id, date); onClose() }}>해제</button>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function PartMembersTab() {
  const store = useAppStore()
  const { members, tasks, settings, overrides } = partData(store.data)
  const wk = useWeek()
  const today = todayISO()
  const [filter, setFilter] = useState<Filter>('ALL')
  const [capCell, setCapCell] = useState<{ member: Member; date: string } | null>(null)
  const [modal, setModal] = useState<TaskModalState | null>(null)
  const [completing, setCompleting] = useState<ID | null>(null)

  const views = buildTaskViews(tasks)
  const leaves = flattenViews(views).filter((v) => !v.isParent)
  const unassigned = leaves.filter((v) => !v.task.assigneeId)

  const rows = members.map((m) => {
    const loads = memberDayLoads({
      memberId: m.id, views, dates: wk.workWeek, overrides, settings, todayISO: today,
    })
    const week = weeklySummary(loads, settings)
    const mine = leaves.filter((v) => v.task.assigneeId === m.id &&
      v.startDate <= wk.workWeek[4] && v.endDate >= wk.workWeek[0])
    const hasRisk = mine.some((v) => isAtRisk(v, today, settings))
    return { m, loads, week, mine, hasRisk }
  }).filter((r) =>
    filter === 'ALL' ? true
    : filter === 'OVERLOAD' ? r.week.status === 'OVERLOAD'
    : filter === 'IDLE' ? r.week.status === 'IDLE'
    : r.hasRisk)

  const filterBtn = (f: Filter, label: string) => (
    <button
      className={`rounded px-2 py-0.5 text-xs ${filter === f ? 'bg-blue-600 text-white' : 'border hover:bg-gray-100'}`}
      onClick={() => setFilter(f)}
    >{label}</button>
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <WeekBar week={wk.workWeek} onPrev={wk.prev} onToday={wk.today} onNext={wk.next} />
        <div className="ml-auto flex gap-1">
          {filterBtn('ALL', '전체 인원')}
          {filterBtn('OVERLOAD', '🔥 과부하만')}
          {filterBtn('IDLE', '🟡 여유만')}
          {filterBtn('RISK', '🚨 지연임박만')}
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border bg-white">
        <div className="grid min-w-[800px]" style={{ gridTemplateColumns: '180px repeat(5, minmax(0, 1fr))' }}>
          <div className="border-b bg-gray-50 px-2 py-1 text-xs font-medium text-gray-500">파트원 (주간 가동률)</div>
          {['월', '화', '수', '목', '금'].map((d, i) => (
            <div key={d} className="border-b bg-gray-50 px-2 py-1 text-center text-xs text-gray-500">
              {d} ({wk.workWeek[i].slice(5)})
            </div>
          ))}
          {rows.map(({ m, loads, week, mine }) => (
            <div key={m.id} className="contents">
              <div className="border-b px-2 py-2">
                <div className="text-sm font-medium">👤 {m.name}{m.role === 'LEADER' ? ' (파트장)' : ''}</div>
                <div className="text-xs text-gray-500">
                  {LOAD_ICON[week.status]} {LOAD_NAME[week.status]} (주 {fmtH(week.totalHours)})
                </div>
              </div>
              {loads.map((l: DayLoad) => (
                <button
                  key={l.date}
                  className={`border-b border-l px-1 py-2 text-center text-xs ${LOAD_BG[l.status]} hover:opacity-80`}
                  onClick={() => setCapCell({ member: m, date: l.date })}
                  title="클릭해서 연차·반차·가용시간 등록"
                >
                  {fmtH(l.hours)} {LOAD_ICON[l.status]}
                  {l.capacityLabel && <div className="font-medium">{l.capacityLabel}</div>}
                </button>
              ))}
              <div className="col-span-6 border-b px-2 py-1">
                {mine.map((v) => (
                  <div key={v.task.id} className="flex items-center gap-1">
                    <div className="flex-1">
                      <TaskBar view={v} days={wk.workWeek} todayISO={today} settings={settings}
                        onClick={() => setModal({ mode: 'edit', taskId: v.task.id })} />
                    </div>
                    {hasEffortVariance(v.task, settings.varianceThresholdRatio) && <Badge tone="yellow">⚠️ 공수편차</Badge>}
                    {v.status !== 'DONE' && (
                      <button className="rounded border px-1.5 py-0.5 text-xs hover:bg-gray-100"
                        onClick={() => setCompleting(v.task.id)}>완료</button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      {unassigned.length > 0 && (
        <div className="rounded-lg border border-yellow-300 bg-yellow-50 p-3 text-sm">
          <p className="mb-1 font-medium text-yellow-800">⚠️ 미배정 TASK {unassigned.length}건 — 담당자를 지정하세요</p>
          {unassigned.map((v) => (
            <button key={v.task.id} className="mr-2 text-xs text-blue-700 underline"
              onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}>{v.task.title}</button>
          ))}
        </div>
      )}
      {capCell && <CapacityDialog member={capCell.member} date={capCell.date} onClose={() => setCapCell(null)} />}
      {modal && <TaskModal state={modal} onClose={() => setModal(null)} onSwitch={setModal} />}
      {completing && <CompleteDialog taskId={completing} onClose={() => setCompleting(null)} />}
    </div>
  )
}
