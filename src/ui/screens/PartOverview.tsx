import { useState } from 'react'
import { PartMembersTab } from './PartMembersTab'
import { PartTasksTab } from './PartTasksTab'

export function PartOverview() {
  const [tab, setTab] = useState<'members' | 'tasks'>('members')
  const tabCls = (active: boolean) =>
    `-mb-px border-b-2 px-1 pt-1 pb-2.5 text-sm transition-colors ${
      active
        ? 'border-accent font-semibold text-ink'
        : 'border-transparent font-medium text-ink-faint hover:text-ink-soft'
    }`
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-5 border-b border-line-strong/60">
        <button className={tabCls(tab === 'members')} onClick={() => setTab('members')}>
          👥 파트원별 주간현황
        </button>
        <button className={tabCls(tab === 'tasks')} onClick={() => setTab('tasks')}>
          📋 TASK별 진행현황
        </button>
      </div>
      {tab === 'members' ? <PartMembersTab /> : <PartTasksTab />}
    </div>
  )
}
