import { useState } from 'react'
import { PartMembersTab } from './PartMembersTab'
import { PartTasksTab } from './PartTasksTab'

export function PartOverview() {
  const [tab, setTab] = useState<'members' | 'tasks'>('members')
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-1">
        <button
          className={`rounded-t px-3 py-1.5 text-sm ${tab === 'members' ? 'border border-b-0 bg-white font-medium' : 'text-gray-500 hover:text-gray-800'}`}
          onClick={() => setTab('members')}
        >👥 파트원별 주간현황</button>
        <button
          className={`rounded-t px-3 py-1.5 text-sm ${tab === 'tasks' ? 'border border-b-0 bg-white font-medium' : 'text-gray-500 hover:text-gray-800'}`}
          onClick={() => setTab('tasks')}
        >📋 TASK별 진행현황</button>
      </div>
      {tab === 'members' ? <PartMembersTab /> : <PartTasksTab />}
    </div>
  )
}
