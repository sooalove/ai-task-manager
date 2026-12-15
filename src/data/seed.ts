import type { Member, Task, TaskTemplate } from '../types'
import { weekDatesOf } from '../domain/dates'
import type { AppData } from './repository'
import { defaultSettings, SCHEMA_VERSION } from './repository'
import { newId as makeId } from '../domain/uid'

export function makeSeed(todayISO: string): AppData {
  const id = () => makeId()
  const now = new Date().toISOString()
  const [mon, tue, wed, thu, fri] = weekDatesOf(todayISO)

  const dataPart = id()
  const crmPart = id()
  const leader = id()
  const park = id()
  const choi = id()
  const crmLead = id()
  const deploy = id()

  const members: Member[] = [
    { id: leader, partId: dataPart, name: '김파트장', employeeNo: '100001', role: 'LEADER' },
    { id: park, partId: dataPart, name: '박대리', employeeNo: '200002', role: 'MEMBER' },
    { id: choi, partId: dataPart, name: '최사원', employeeNo: '300003', role: 'MEMBER' },
    { id: crmLead, partId: crmPart, name: '이팀장', employeeNo: '400004', role: 'LEADER' },
  ]

  const tasks: Task[] = [
    {
      id: deploy, partId: dataPart, cycleType: 'SINGLE', title: 'CRM 시스템 배포',
      description: '신규 CRM 운영 반영', assigneeId: park,
      startDate: mon, endDate: thu, status: 'IN_PROGRESS',
      estimatedHours: 10, progress: 0, checklist: [], createdAt: now, updatedAt: now,
    },
    {
      id: id(), partId: dataPart, parentTaskId: deploy, cycleType: 'SINGLE',
      title: '배포 계획서 작성', assigneeId: park,
      startDate: mon, endDate: tue, status: 'DONE',
      estimatedHours: 4, actualHours: 5, progress: 100, checklist: [],
      createdAt: now, updatedAt: now,
    },
    {
      id: id(), partId: dataPart, parentTaskId: deploy, cycleType: 'SINGLE',
      title: '운영 배포 및 점검', assigneeId: park,
      startDate: wed, endDate: thu, status: 'TODO',
      estimatedHours: 6, progress: 0,
      checklist: [
        { id: id(), text: '운영 반영', done: false },
        { id: id(), text: '모니터링 1일', done: false },
      ],
      createdAt: now, updatedAt: now,
    },
    {
      id: id(), partId: dataPart, cycleType: 'ONGOING', title: '긴급 보안 패치 적용',
      assigneeId: choi, startDate: tue, endDate: fri, status: 'IN_PROGRESS',
      estimatedHours: 3, progress: 50, checklist: [], createdAt: now, updatedAt: now,
    },
  ]

  const templates: TaskTemplate[] = [
    {
      id: id(), partId: dataPart, cycleType: 'WEEKLY', title: 'BI/DW 데이터 추출',
      prerequisites: 'DW 접근 권한', estimatedHours: 4,
      checklist: [{ text: '추출 쿼리 실행' }, { text: '결과 검증 및 공유' }],
      children: [], defaultAssigneeId: choi, version: 1,
      history: [{ version: 1, at: now, byName: '데모', action: 'CREATED', changes: ['템플릿 생성'] }],
      updatedAt: now,
    },
  ]

  return {
    schemaVersion: SCHEMA_VERSION,
    parts: [
      { id: dataPart, name: '데이터파트', createdAt: now },
      { id: crmPart, name: 'CRM파트', createdAt: now },
    ],
    members, tasks, templates,
    capacityOverrides: [
      { id: id(), partId: dataPart, memberId: choi, date: wed, availableHours: 4, label: '반차' },
    ],
    settings: [defaultSettings(dataPart), defaultSettings(crmPart)],
    feedback: [],
    currentPartId: dataPart,
    currentMemberId: park,
  }
}
