import { useState } from 'react'
import type { ID } from '../../types'
import { buildTaskViews, flattenViews, type TaskView } from '../../domain/progress'
import { isAtRisk } from '../../domain/risk'
import { partData, useAppStore } from '../../store/useAppStore'
import { ProgressBar } from '../components/ProgressBar'
import { TaskBar } from '../components/TaskBar'
import { WeekBar } from '../components/WeekBar'
import { CompleteDialog, TaskModal, type TaskModalState } from '../TaskModal'
import { fmtH, STATUS_LABEL, todayISO } from '../format'
import { useWeek } from '../useWeek'

function SummaryCard({ label, items, tone }: { label: string; items: TaskView[]; tone: string }) {
  const hours = items.reduce((s, v) => s + v.estimatedHours, 0)
  return (
    <div className="rounded-lg border bg-white p-3">
      <div className={`text-xs ${tone}`}>{label}</div>
      <div className="text-xl font-bold">
        {items.length}건 <span className="text-sm font-normal text-gray-500">/ {fmtH(hours)}</span>
      </div>
    </div>
  )
}

export function MyDashboard() {
  const store = useAppStore()
  const { tasks, settings } = partData(store.data)
  const me = store.data.currentMemberId
  const wk = useWeek()
  const today = todayISO()
  const [modal, setModal] = useState<TaskModalState | null>(null)
  const [completing, setCompleting] = useState<ID | null>(null)
  const [expanded, setExpanded] = useState<ID | null>(null)

  if (!me) return <p className="text-sm text-gray-500">상단에서 사용자를 선택하세요.</p>

  const views = buildTaskViews(tasks)
  const mine = flattenViews(views).filter((v) => !v.isParent && v.task.assigneeId === me)
  const buckets = {
    todo: mine.filter((v) => v.status === 'TODO'),
    doing: mine.filter((v) => v.status === 'IN_PROGRESS'),
    atRisk: mine.filter((v) => isAtRisk(v, today, settings)),
  }
  const inWeek = mine.filter((v) => v.startDate <= wk.workWeek[4] && v.endDate >= wk.workWeek[0])

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-3">
        <SummaryCard label="예정" items={buckets.todo} tone="text-sky-600" />
        <SummaryCard label="진행 중" items={buckets.doing} tone="text-blue-600" />
        <SummaryCard label="지연 임박" items={buckets.atRisk} tone="text-red-600" />
      </div>
      <div className="rounded-lg border bg-white p-3">
        <div className="flex items-center justify-between">
          <WeekBar week={wk.workWeek} onPrev={wk.prev} onToday={wk.today} onNext={wk.next} />
          <button
            className="rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700"
            onClick={() => setModal({ mode: 'create' })}
          >+ 새 TASK 등록</button>
        </div>
        <div className="grid border-b pb-1 text-center text-xs text-gray-500"
          style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
          {['월', '화', '수', '목', '금'].map((d, i) => (
            <div key={d}>{d} ({wk.workWeek[i].slice(5)})</div>
          ))}
        </div>
        {inWeek.length === 0 && <p className="py-4 text-center text-sm text-gray-400">이번 주 배정된 TASK가 없습니다.</p>}
        {inWeek.map((v) => (
          <div key={v.task.id}>
            <TaskBar
              view={v} days={wk.workWeek} todayISO={today} settings={settings}
              onClick={() => setExpanded(expanded === v.task.id ? null : v.task.id)}
            />
            {expanded === v.task.id && (
              <div className="mb-2 flex flex-col gap-2 rounded border bg-gray-50 p-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-500">{v.startDate} ~ {v.endDate} · {STATUS_LABEL[v.status]}</span>
                  <div className="w-32"><ProgressBar value={v.progress} /></div>
                  <span className="text-xs">{v.progress}%</span>
                  <div className="ml-auto flex gap-2">
                    <button className="rounded border px-2 py-0.5 text-xs hover:bg-gray-100"
                      onClick={() => setModal({ mode: 'edit', taskId: v.task.id })}>편집</button>
                    {v.status !== 'DONE' && (
                      <button className="rounded bg-green-600 px-2 py-0.5 text-xs text-white hover:bg-green-700"
                        onClick={() => setCompleting(v.task.id)}>완료</button>
                    )}
                    {v.status === 'DONE' && (
                      <button className="rounded border px-2 py-0.5 text-xs hover:bg-gray-100"
                        onClick={() => store.setStatus(v.task.id, 'IN_PROGRESS')}>완료 취소</button>
                    )}
                  </div>
                </div>
                {v.task.checklist.length > 0 ? (
                  <div className="flex flex-col gap-1">
                    {v.task.checklist.map((c) => (
                      <label key={c.id} className="flex items-center gap-2">
                        <input type="checkbox" checked={c.done}
                          onChange={() => store.toggleChecklistItem(v.task.id, c.id)} />
                        <span className={c.done ? 'text-gray-400 line-through' : ''}>{c.text}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  v.status !== 'DONE' && (
                    <label className="flex items-center gap-2 text-xs">
                      진행률 직접 입력
                      <input type="number" min={0} max={100} className="w-20 rounded border px-2 py-0.5"
                        value={v.progress}
                        onChange={(e) => store.setProgress(v.task.id, Number(e.target.value))} />
                      %
                      {v.status === 'TODO' && (
                        <button className="rounded border px-2 py-0.5 hover:bg-gray-100"
                          onClick={() => store.setStatus(v.task.id, 'IN_PROGRESS')}>시작</button>
                      )}
                    </label>
                  )
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {modal && <TaskModal state={modal} onClose={() => setModal(null)} onSwitch={setModal} />}
      {completing && <CompleteDialog taskId={completing} onClose={() => setCompleting(null)} />}
    </div>
  )
}
