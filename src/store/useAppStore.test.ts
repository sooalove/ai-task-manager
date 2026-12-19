import { describe, expect, it } from 'vitest'
import type { AppData, Repository } from '../data/repository'
import { CorruptDataError, emptyData } from '../data/repository'
import { buildTaskViews } from '../domain/progress'
import { createAppStore, type TaskInput } from './useAppStore'

class MemoryRepo implements Repository {
  data: AppData | null = null
  load() { return this.data }
  save(d: AppData) { this.data = d }
}

const TODAY = '2026-12-09' // 수요일

function freshStore() {
  const repo = new MemoryRepo()
  const store = createAppStore(repo, TODAY)
  return { repo, store }
}

function mkInput(partial: Partial<TaskInput>): TaskInput {
  return {
    title: '새 작업', cycleType: 'SINGLE',
    startDate: '2026-12-07', endDate: '2026-12-11',
    estimatedHours: 2, progress: 0, checklist: [],
    ...partial,
  }
}

describe('useAppStore', () => {
  it('빈 저장소면 시드가 투입되고 저장된다', () => {
    const { repo, store } = freshStore()
    const d = store.getState().data
    expect(d.parts.map((p) => p.name)).toEqual(['데이터파트', 'CRM파트'])
    expect(repo.data).not.toBeNull()
  })

  it('createTask 검증: 역순 날짜·단위 위반·깊이 초과를 막는다', () => {
    const { store } = freshStore()
    const s = store.getState()
    expect(s.createTask(mkInput({ startDate: '2026-12-11', endDate: '2026-12-07' }))).toMatchObject({ ok: false })
    expect(s.createTask(mkInput({ estimatedHours: 0.3 }))).toMatchObject({ ok: false })
    expect(s.createTask(mkInput({ estimatedHours: 1.7 }))).toMatchObject({ ok: false })
    const parent = s.createTask(mkInput({ title: '상위' }))
    if (!parent.ok) throw new Error('상위 생성 실패')
    const child = store.getState().createTask(mkInput({ title: '하위', parentTaskId: parent.id, assigneeId: 'any' }))
    if (!child.ok) throw new Error('하위 생성 실패')
    // 하위의 하위는 거부 (최대 2단계)
    expect(store.getState().createTask(mkInput({ parentTaskId: child.id, assigneeId: 'any' })))
      .toMatchObject({ ok: false })
  })

  it('하위 생성 후 롤업이 뷰에 반영된다', () => {
    const { store } = freshStore()
    const parent = store.getState().createTask(mkInput({ title: 'P', estimatedHours: 1 }))
    if (!parent.ok) throw new Error()
    store.getState().createTask(mkInput({ title: 'A', parentTaskId: parent.id, assigneeId: 'm', estimatedHours: 2, progress: 100 }))
    store.getState().createTask(mkInput({ title: 'B', parentTaskId: parent.id, assigneeId: 'm', estimatedHours: 6, progress: 0 }))
    const view = buildTaskViews(store.getState().data.tasks).find((v) => v.task.id === parent.id)!
    expect(view.estimatedHours).toBe(8)
    expect(view.progress).toBe(25)
  })

  it('체크리스트 전부 삭제 시 마지막 자동 진행률을 수동값으로 승계 (스펙 엣지 #4)', () => {
    const { store } = freshStore()
    const r = store.getState().createTask(mkInput({
      checklist: [
        { id: 'a', text: '1', done: true },
        { id: 'b', text: '2', done: false },
      ],
    }))
    if (!r.ok) throw new Error()
    store.getState().updateTask(r.id, { checklist: [] })
    const t = store.getState().data.tasks.find((t) => t.id === r.id)!
    expect(t.progress).toBe(50)
  })

  it('removeMember: 담당 TASK 미배정 전환 + 연차 삭제 (스펙 엣지 #6)', () => {
    const { store } = freshStore()
    const d = store.getState().data
    const choi = d.members.find((m) => m.name === '최사원')!
    store.getState().removeMember(choi.id)
    const after = store.getState().data
    expect(after.members.some((m) => m.id === choi.id)).toBe(false)
    expect(after.tasks.some((t) => t.assigneeId === choi.id)).toBe(false)
    expect(after.capacityOverrides.some((c) => c.memberId === choi.id)).toBe(false)
  })

  it('generateNextPeriods: 생성 → 같은 기간 재생성은 DUPLICATE (스펙 엣지 #7)', () => {
    const { store } = freshStore()
    const tpl = store.getState().data.templates[0]
    const before = store.getState().data.tasks.length
    const r1 = store.getState().generateNextPeriods([tpl.id], TODAY)
    expect(r1[0].result).toBe('CREATED')
    expect(store.getState().data.tasks.length).toBe(before + 1)
    const r2 = store.getState().generateNextPeriods([tpl.id], TODAY)
    expect(r2[0].result).toBe('DUPLICATE')
    expect(store.getState().data.tasks.length).toBe(before + 1)
    // 생성된 TASK는 다음 주(2026-W50) 월~금
    const created = store.getState().data.tasks.find((t) => t.templateId === tpl.id)!
    expect(created.startDate).toBe('2026-12-14')
    expect(created.endDate).toBe('2026-12-18')
  })

  it('completeTask: DONE + actualHours + 체크 일괄 완료, 반복이면 템플릿 갱신 제안', () => {
    const { store } = freshStore()
    store.getState().generateNextPeriods([store.getState().data.templates[0].id], TODAY)
    const gen = store.getState().data.tasks.find((t) => t.templateId)!
    const offer = store.getState().completeTask(gen.id, 7)
    expect(offer.canRefineTemplate).toBe(true)
    const done = store.getState().data.tasks.find((t) => t.id === gen.id)!
    expect(done.status).toBe('DONE')
    expect(done.actualHours).toBe(7)
    expect(done.checklist.every((c) => c.done)).toBe(true)
    // 갱신 실행 → 템플릿 공수가 실제값으로
    store.getState().refineTemplateFrom(gen.id)
    expect(store.getState().data.templates[0].estimatedHours).toBe(7)
  })

  it('SINGLE TASK 완료는 템플릿 제안 없음', () => {
    const { store } = freshStore()
    const r = store.getState().createTask(mkInput({}))
    if (!r.ok) throw new Error()
    expect(store.getState().completeTask(r.id).canRefineTemplate).toBe(false)
  })

  it('export → import round-trip', () => {
    const { store } = freshStore()
    const json = store.getState().exportData()
    const r = store.getState().importData(json)
    expect(r).toMatchObject({ ok: true })
    expect(store.getState().importData('깨진 텍스트')).toMatchObject({ ok: false })
  })

  it('switchPart: 파트 전환 시 그 파트 첫 구성원이 현재 사용자', () => {
    const { store } = freshStore()
    const crm = store.getState().data.parts.find((p) => p.name === 'CRM파트')!
    store.getState().switchPart(crm.id)
    const d = store.getState().data
    expect(d.currentPartId).toBe(crm.id)
    expect(d.members.find((m) => m.id === d.currentMemberId)?.name).toBe('이팀장')
  })

  it('removeMember 후 미배정 하위 TASK 편집 가능 (스펙 엣지 #6 recovery)', () => {
    const { store } = freshStore()
    // 상위 TASK 생성
    const parentRes = store.getState().createTask(mkInput({ title: '상위 작업' }))
    if (!parentRes.ok) throw new Error()
    const parentId = parentRes.id
    // 하위 TASK 생성 (담당자 지정)
    const d = store.getState().data
    const assignee = d.members.find((m) => m.name === '최사원')!
    const childRes = store.getState().createTask(mkInput({
      title: '하위 작업',
      parentTaskId: parentId,
      assigneeId: assignee.id,
    }))
    if (!childRes.ok) throw new Error()
    const childId = childRes.id
    // removeMember 실행 (할당된 담당자 제거)
    store.getState().removeMember(assignee.id)
    // 미배정된 하위 TASK 편집 → 성공해야 함
    const updateRes = store.getState().updateTask(childId, { title: '새 제목' })
    expect(updateRes).toMatchObject({ ok: true })
    expect(store.getState().data.tasks.find((t) => t.id === childId)?.title).toBe('새 제목')
  })

  it('신규 하위 TASK 생성 시 담당자 없으면 거부', () => {
    const { store } = freshStore()
    const parentRes = store.getState().createTask(mkInput({ title: '상위 작업' }))
    if (!parentRes.ok) throw new Error()
    // 담당자 없이 하위 TASK 생성 시도 → 거부
    const childRes = store.getState().createTask(mkInput({
      title: '하위 작업',
      parentTaskId: parentRes.id,
      assigneeId: undefined,
    }))
    expect(childRes).toMatchObject({ ok: false })
  })

  it('loadError 경로: CorruptDataError 처리 및 save 가드', () => {
    class CorruptRepo implements Repository {
      saves = 0
      load(): AppData | null {
        throw new CorruptDataError('broken')
      }
      save() { this.saves += 1 }
    }
    const repo = new CorruptRepo()
    const store = createAppStore(repo, TODAY)
    // 초기 상태: loadError=true, emptyData
    expect(store.getState().loadError).toBe(true)
    expect(store.getState().data.parts.length).toBe(0)
    // addPart 시 save 되지 않음
    store.getState().addPart('테스트 파트', '테스터')
    expect(repo.saves).toBe(0)
    // importData로 정상 복구
    const normalStore = createAppStore(new MemoryRepo(), TODAY)
    const exportedJson = normalStore.getState().exportData()
    const importRes = store.getState().importData(exportedJson)
    expect(importRes).toMatchObject({ ok: true })
    expect(store.getState().loadError).toBe(false)
    // 이후 addPart는 save됨
    store.getState().addPart('테스트 파트 2', '테스터')
    expect(repo.saves).toBeGreaterThan(0)
  })

  it('updateTask: description을 비우면 실제로 지워지고, 키 미포함 시엔 유지된다', () => {
    const { store } = freshStore()
    const r = store.getState().createTask(mkInput({ title: '지우기', description: '본문' }))
    if (!r.ok) throw new Error()
    store.getState().updateTask(r.id, { title: '제목만' }) // description 키 없음 → 유지
    expect(store.getState().data.tasks.find((t) => t.id === r.id)!.description).toBe('본문')
    store.getState().updateTask(r.id, { description: undefined }) // 명시적 비움 → 삭제
    expect(store.getState().data.tasks.find((t) => t.id === r.id)!.description).toBeUndefined()
  })
})

describe('로그인', () => {
  it('비밀번호 미설정 구성원은 바로 로그인된다', async () => {
    const { store } = freshStore()
    const park = store.getState().data.members.find((m) => m.name === '박대리')!
    const r = await store.getState().login(park.id)
    expect(r).toMatchObject({ ok: true })
    const d = store.getState().data
    expect(d.loggedInMemberId).toBe(park.id)
    expect(d.currentMemberId).toBe(park.id)
    expect(d.currentPartId).toBe(park.partId)
  })

  it('비밀번호 설정 후: 비번 없음/오답은 거부, 정답은 로그인', async () => {
    const { store } = freshStore()
    const park = store.getState().data.members.find((m) => m.name === '박대리')!
    await store.getState().setPassword(park.id, '1234')
    expect(await store.getState().login(park.id)).toMatchObject({ ok: false })
    expect(await store.getState().login(park.id, '9999')).toMatchObject({ ok: false })
    expect(await store.getState().login(park.id, '1234')).toMatchObject({ ok: true })
  })

  it('setPassword(null)로 초기화하면 비밀번호 없이 로그인된다', async () => {
    const { store } = freshStore()
    const park = store.getState().data.members.find((m) => m.name === '박대리')!
    await store.getState().setPassword(park.id, '1234')
    await store.getState().setPassword(park.id, null)
    expect(await store.getState().login(park.id)).toMatchObject({ ok: true })
  })

  it('logout은 로그인 상태만 해제한다', async () => {
    const { store } = freshStore()
    const park = store.getState().data.members.find((m) => m.name === '박대리')!
    await store.getState().login(park.id)
    store.getState().logout()
    expect(store.getState().data.loggedInMemberId).toBeUndefined()
  })

  it('로그인한 본인은 removeMember로 제거되지 않는다', async () => {
    const { store } = freshStore()
    const park = store.getState().data.members.find((m) => m.name === '박대리')!
    await store.getState().login(park.id)
    store.getState().removeMember(park.id)
    expect(store.getState().data.members.some((m) => m.id === park.id)).toBe(true)
  })

  it('addPart는 파트장과 함께 생성하고 현재 파트를 바꾸지 않는다', () => {
    const { store } = freshStore()
    const before = store.getState().data.currentPartId
    const id = store.getState().addPart('신규파트', '신규장')
    const d = store.getState().data
    expect(d.currentPartId).toBe(before)
    expect(d.members.find((m) => m.partId === id)).toMatchObject({ name: '신규장', role: 'LEADER' })
  })
})

describe('멀티 담당 분할 생성', () => {
  it('2명 이상이면 상위 + 담당자별 하위로 분할 생성된다 (공수 균등)', () => {
    const { store } = freshStore()
    const d = store.getState().data
    const park = d.members.find((m) => m.name === '박대리')!
    const choi = d.members.find((m) => m.name === '최사원')!
    const r = store.getState().createTaskForAssignees(
      mkInput({ title: '공동 작업', estimatedHours: 3 }),
      [park.id, choi.id],
    )
    if (!r.ok) throw new Error(r.error)
    const after = store.getState().data.tasks
    const parent = after.find((t) => t.id === r.id)!
    const children = after.filter((t) => t.parentTaskId === r.id)
    expect(parent.assigneeId).toBeUndefined()
    expect(children).toHaveLength(2)
    expect(children.map((c) => c.assigneeId).sort()).toEqual([park.id, choi.id].sort())
    expect(children.map((c) => c.estimatedHours)).toEqual([1.5, 1.5])
    expect(children.every((c) => c.title === '공동 작업')).toBe(true)
    const view = buildTaskViews(after).find((v) => v.task.id === r.id)!
    expect(view.estimatedHours).toBe(3)
  })

  it('1명이면 일반 단일 TASK로 생성된다', () => {
    const { store } = freshStore()
    const park = store.getState().data.members.find((m) => m.name === '박대리')!
    const r = store.getState().createTaskForAssignees(mkInput({ title: '단독' }), [park.id])
    if (!r.ok) throw new Error(r.error)
    const t = store.getState().data.tasks.find((x) => x.id === r.id)!
    expect(t.assigneeId).toBe(park.id)
    expect(store.getState().data.tasks.some((x) => x.parentTaskId === r.id)).toBe(false)
  })

  it('공수가 인원수×단위보다 작으면 거부', () => {
    const { store } = freshStore()
    const ms = store.getState().data.members.filter((m) => m.partId === store.getState().data.currentPartId)
    const r = store.getState().createTaskForAssignees(
      mkInput({ estimatedHours: 1 }),
      ms.slice(0, 3).map((m) => m.id),
    )
    expect(r.ok).toBe(false)
  })
})

describe('구간 나누기 (splitTask)', () => {
  it('단일 TASK를 N개 하위 구간으로 나눈다 (기간·공수 분할, 담당 유지)', () => {
    const { store } = freshStore()
    const park = store.getState().data.members.find((m) => m.name === '박대리')!
    const r = store.getState().createTask(mkInput({
      title: '보고서 작성', assigneeId: park.id,
      startDate: '2026-12-07', endDate: '2026-12-18', // 영업일 10일
      estimatedHours: 6, progress: 40,
    }))
    if (!r.ok) throw new Error(r.error)
    const sr = store.getState().splitTask(r.id, 3)
    expect(sr).toMatchObject({ ok: true })
    const d = store.getState().data
    const children = d.tasks.filter((t) => t.parentTaskId === r.id)
    expect(children).toHaveLength(3)
    expect(children.map((c) => c.title)).toEqual(['보고서 작성 (1차)', '보고서 작성 (2차)', '보고서 작성 (3차)'])
    expect(children.map((c) => c.estimatedHours)).toEqual([2, 2, 2])
    expect(children[0]).toMatchObject({ startDate: '2026-12-07', endDate: '2026-12-10', assigneeId: park.id })
    expect(children[2]).toMatchObject({ startDate: '2026-12-16', endDate: '2026-12-18' })
    // 수동 진행률은 1차 구간이 승계
    expect(children[0].progress).toBe(40)
    expect(children[1].progress).toBe(0)
    // 롤업: 상위 기간/공수가 하위에서 파생
    const view = buildTaskViews(d.tasks).find((v) => v.task.id === r.id)!
    expect(view.isParent).toBe(true)
    expect(view.estimatedHours).toBe(6)
  })

  it('체크리스트는 마지막 구간으로 이동한다', () => {
    const { store } = freshStore()
    const r = store.getState().createTask(mkInput({
      startDate: '2026-12-07', endDate: '2026-12-11', estimatedHours: 2,
      checklist: [{ id: 'c1', text: '검토', done: true }],
    }))
    if (!r.ok) throw new Error(r.error)
    store.getState().splitTask(r.id, 2)
    const d = store.getState().data
    const parent = d.tasks.find((t) => t.id === r.id)!
    const children = d.tasks.filter((t) => t.parentTaskId === r.id)
    expect(parent.checklist).toEqual([])
    expect(children[0].checklist).toEqual([])
    expect(children[1].checklist.map((c) => ({ text: c.text, done: c.done }))).toEqual([{ text: '검토', done: true }])
  })

  it('하위가 이미 있거나 영업일·공수가 부족하면 거부', () => {
    const { store } = freshStore()
    const deploy = store.getState().data.tasks.find((t) => t.title === 'CRM 시스템 배포')!
    expect(store.getState().splitTask(deploy.id, 2).ok).toBe(false) // 이미 하위 있음
    const r = store.getState().createTask(mkInput({ startDate: '2026-12-07', endDate: '2026-12-08', estimatedHours: 2 }))
    if (!r.ok) throw new Error(r.error)
    expect(store.getState().splitTask(r.id, 3).ok).toBe(false) // 영업일 2 < 3
    const r2 = store.getState().createTask(mkInput({ startDate: '2026-12-07', endDate: '2026-12-11', estimatedHours: 0.5 }))
    if (!r2.ok) throw new Error(r2.error)
    expect(store.getState().splitTask(r2.id, 2).ok).toBe(false) // 공수 0.5 < 2×0.5
  })
})

describe('상위+하위 일괄 생성 (createTaskWithChildren)', () => {
  it('상위와 하위 행들을 한 번에 생성하고 롤업된다', () => {
    const { store } = freshStore()
    const d = store.getState().data
    const park = d.members.find((m) => m.name === '박대리')!
    const choi = d.members.find((m) => m.name === '최사원')!
    const r = store.getState().createTaskWithChildren(
      mkInput({ title: '신규 프로젝트', estimatedHours: 1 }),
      [
        { title: '설계', assigneeIds: [park.id], startDate: '2026-12-07', endDate: '2026-12-09', estimatedHours: 4 },
        { title: '구현', assigneeIds: [choi.id], startDate: '2026-12-10', endDate: '2026-12-11', estimatedHours: 6 },
      ],
    )
    if (!r.ok) throw new Error(r.error)
    const after = store.getState().data.tasks
    const children = after.filter((t) => t.parentTaskId === r.id)
    expect(children.map((c) => c.title)).toEqual(['설계', '구현'])
    const view = buildTaskViews(after).find((v) => v.task.id === r.id)!
    expect(view.estimatedHours).toBe(10)
    expect(view.startDate).toBe('2026-12-07')
    expect(view.endDate).toBe('2026-12-11')
  })

  it('하위 행 하나라도 유효하지 않으면 아무것도 생성되지 않는다 (원자성)', () => {
    const { store } = freshStore()
    const park = store.getState().data.members.find((m) => m.name === '박대리')!
    const before = store.getState().data.tasks.length
    const r = store.getState().createTaskWithChildren(
      mkInput({ title: '신규 프로젝트' }),
      [
        { title: '설계', assigneeIds: [park.id], startDate: '2026-12-07', endDate: '2026-12-09', estimatedHours: 4 },
        { title: '', assigneeIds: [park.id], startDate: '2026-12-10', endDate: '2026-12-11', estimatedHours: 6 },
      ],
    )
    expect(r.ok).toBe(false)
    expect(store.getState().data.tasks.length).toBe(before)
  })

  it('하위 행에 담당자가 없으면 거부', () => {
    const { store } = freshStore()
    const r = store.getState().createTaskWithChildren(
      mkInput({ title: '신규 프로젝트' }),
      [{ title: '설계', assigneeIds: [], startDate: '2026-12-07', endDate: '2026-12-09', estimatedHours: 4 }],
    )
    expect(r.ok).toBe(false)
  })
})

describe('커스텀 속성 설정', () => {
  it('속성을 추가·수정·삭제하고, 삭제 시 TASK의 값도 정리된다', () => {
    const { store } = freshStore()
    store.getState().saveCustomField({
      name: '업무구분', isHeader: true,
      options: [{ label: '운영' }, { label: '개발' }],
    })
    let fields = store.getState().data.settings.find((s) => s.partId === store.getState().data.currentPartId)!.customFields
    expect(fields).toHaveLength(1)
    expect(fields[0]).toMatchObject({ name: '업무구분', isHeader: true })
    expect(fields[0].options.map((o) => o.label)).toEqual(['운영', '개발'])

    // TASK에 값 지정
    const r = store.getState().createTask(mkInput({ title: '값 있는 작업' }))
    if (!r.ok) throw new Error(r.error)
    store.getState().updateTask(r.id, { customFields: { [fields[0].id]: fields[0].options[1].id } })
    expect(store.getState().data.tasks.find((t) => t.id === r.id)!.customFields)
      .toEqual({ [fields[0].id]: fields[0].options[1].id })

    // 수정: 이름·헤더 여부 변경
    store.getState().saveCustomField({ id: fields[0].id, name: '구분', isHeader: false, options: fields[0].options })
    fields = store.getState().data.settings.find((s) => s.partId === store.getState().data.currentPartId)!.customFields
    expect(fields[0]).toMatchObject({ name: '구분', isHeader: false })

    // 삭제: TASK 값도 함께 제거
    store.getState().deleteCustomField(fields[0].id)
    expect(store.getState().data.settings.find((s) => s.partId === store.getState().data.currentPartId)!.customFields).toHaveLength(0)
    expect(store.getState().data.tasks.find((t) => t.id === r.id)!.customFields).toEqual({})
  })
})

describe('하위 멀티 담당 일괄 생성', () => {
  it('하위 행에 담당자 여러 명이면 담당자별 하위 TASK로 쪼개진다', () => {
    const { store } = freshStore()
    const d = store.getState().data
    const park = d.members.find((m) => m.name === '박대리')!
    const choi = d.members.find((m) => m.name === '최사원')!
    const r = store.getState().createTaskWithChildren(
      mkInput({ title: '묶음', estimatedHours: 1 }),
      [{ title: '공동 작업', assigneeIds: [park.id, choi.id], startDate: '2026-12-07', endDate: '2026-12-09', estimatedHours: 4 }],
    )
    if (!r.ok) throw new Error(r.error)
    const children = store.getState().data.tasks.filter((t) => t.parentTaskId === r.id)
    expect(children).toHaveLength(2)
    expect(children.map((c) => c.assigneeId).sort()).toEqual([park.id, choi.id].sort())
    expect(children.map((c) => c.estimatedHours)).toEqual([2, 2])
    expect(children.every((c) => c.title === '공동 작업')).toBe(true)
  })

  it('날짜 미지정 하위 행은 상위 기본 일정을 쓴다', () => {
    const { store } = freshStore()
    const park = store.getState().data.members.find((m) => m.name === '박대리')!
    const r = store.getState().createTaskWithChildren(
      mkInput({ title: '묶음', startDate: '2026-12-07', endDate: '2026-12-11' }),
      [{ title: '날짜 없음', assigneeIds: [park.id], startDate: '', endDate: '', estimatedHours: 2 }],
    )
    if (!r.ok) throw new Error(r.error)
    const child = store.getState().data.tasks.find((t) => t.parentTaskId === r.id)!
    expect(child.startDate).toBe('2026-12-07')
    expect(child.endDate).toBe('2026-12-11')
  })
})

describe('반복 설정 생성 (createRecurringTasks)', () => {
  it('WEEKLY 매 2주 × 3회: 14일 간격 TASK 3개, seriesId 공유', () => {
    const { store } = freshStore()
    const s = store.getState()
    const r = s.createRecurringTasks(
      mkInput({ title: '격주 보고', cycleType: 'WEEKLY', assigneeId: s.data.members[0].id,
        checklist: [{ id: 'c1', text: '초안', done: true }] }),
      { interval: 2, end: { type: 'COUNT', count: 3 } },
    )
    expect(r.ok).toBe(true)
    const made = store.getState().data.tasks.filter((t) => t.title === '격주 보고')
    expect(made).toHaveLength(3)
    expect(made.map((t) => t.startDate)).toEqual(['2026-12-07', '2026-12-21', '2027-01-04'])
    expect(made.map((t) => t.endDate)).toEqual(['2026-12-11', '2026-12-25', '2027-01-08'])
    expect(new Set(made.map((t) => t.seriesId)).size).toBe(1)
    expect(made[0].seriesId).toBeDefined()
    // 체크리스트는 회차마다 새 id + 미완료 초기화
    expect(made.every((t) => t.checklist[0].done === false)).toBe(true)
    expect(new Set(made.map((t) => t.checklist[0].id)).size).toBe(3)
    expect(made[0].recurrence).toEqual({ interval: 2, end: { type: 'COUNT', count: 3 } })
  })

  it('단일/상시 주기는 거부한다', () => {
    const { store } = freshStore()
    const r = store.getState().createRecurringTasks(
      mkInput({ cycleType: 'SINGLE' }), { interval: 1, end: { type: 'NONE' } })
    expect(r).toEqual({ ok: false, error: '반복 설정은 주기 업무에서만 쓸 수 있습니다.' })
  })

  it('종료 날짜가 시작일보다 빠르면 거부한다', () => {
    const { store } = freshStore()
    const r = store.getState().createRecurringTasks(
      mkInput({ cycleType: 'WEEKLY' }),
      { interval: 1, end: { type: 'UNTIL', date: '2026-12-01' } })
    expect(r).toEqual({ ok: false, error: '반복 종료 날짜가 시작일보다 빠릅니다.' })
  })
})

describe('반복 시리즈 삭제 (deleteSeriesTasks)', () => {
  function seeded() {
    const { store } = freshStore()
    const s = store.getState()
    s.createRecurringTasks(
      mkInput({ title: '반복 점검', cycleType: 'WEEKLY' }),
      { interval: 1, end: { type: 'COUNT', count: 4 } },
    )
    const made = store.getState().data.tasks
      .filter((t) => t.title === '반복 점검')
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
    return { store, made }
  }
  const remain = (store: ReturnType<typeof freshStore>['store']) =>
    store.getState().data.tasks.filter((t) => t.title === '반복 점검').map((t) => t.startDate).sort()

  it("'이 TASK만'은 해당 회차만 지운다", () => {
    const { store, made } = seeded()
    store.getState().deleteSeriesTasks(made[1].id, 'ONE')
    expect(remain(store)).toEqual([made[0].startDate, made[2].startDate, made[3].startDate])
  })

  it("'이후 전체'는 현재 회차부터 뒤를 모두 지운다", () => {
    const { store, made } = seeded()
    store.getState().deleteSeriesTasks(made[1].id, 'FOLLOWING')
    expect(remain(store)).toEqual([made[0].startDate])
  })

  it("'모든 반복'은 시리즈 전체를 지운다", () => {
    const { store, made } = seeded()
    store.getState().deleteSeriesTasks(made[1].id, 'ALL')
    expect(remain(store)).toEqual([])
  })
})

describe('체크리스트 체크 시 자동 착수 (H2)', () => {
  it('첫 항목을 체크하면 예정 → 진행 중으로 바뀐다', () => {
    const { store } = freshStore()
    const r = store.getState().createTask(mkInput({
      title: '체크 작업',
      checklist: [{ id: 'c1', text: '1단계', done: false }, { id: 'c2', text: '2단계', done: false }],
    }))
    expect(r.ok).toBe(true)
    const id = r.ok ? r.id : ''
    expect(store.getState().data.tasks.find((t) => t.id === id)!.status).toBe('TODO')

    store.getState().toggleChecklistItem(id, 'c1')
    expect(store.getState().data.tasks.find((t) => t.id === id)!.status).toBe('IN_PROGRESS')
  })

  it('체크를 모두 해제해도 진행 중 상태는 유지된다 (착수 사실은 남는다)', () => {
    const { store } = freshStore()
    const r = store.getState().createTask(mkInput({
      title: '체크 작업2', checklist: [{ id: 'c1', text: '1단계', done: false }],
    }))
    const id = r.ok ? r.id : ''
    store.getState().toggleChecklistItem(id, 'c1')
    store.getState().toggleChecklistItem(id, 'c1')
    const t = store.getState().data.tasks.find((x) => x.id === id)!
    expect(t.checklist[0].done).toBe(false)
    expect(t.status).toBe('IN_PROGRESS')
  })

  it('완료된 TASK는 체크를 바꿔도 완료 상태를 유지한다', () => {
    const { store } = freshStore()
    const r = store.getState().createTask(mkInput({
      title: '체크 작업3', checklist: [{ id: 'c1', text: '1단계', done: false }],
    }))
    const id = r.ok ? r.id : ''
    store.getState().completeTask(id, 1)
    store.getState().toggleChecklistItem(id, 'c1')
    expect(store.getState().data.tasks.find((x) => x.id === id)!.status).toBe('DONE')
  })
})

describe('템플릿 버전·히스토리', () => {
  function makeDone(store: ReturnType<typeof freshStore>['store'], withChildren: boolean) {
    const s = store.getState()
    const members = s.data.members.filter((m) => m.partId === s.data.currentPartId)
    if (!withChildren) {
      const r = s.createTask(mkInput({
        title: '주간 리포트', cycleType: 'WEEKLY', assigneeId: members[0].id,
        checklist: [{ id: 'c1', text: '집계', done: false }],
      }))
      const id = r.ok ? r.id : ''
      store.getState().completeTask(id, 3)
      return id
    }
    const r = s.createTaskWithChildren(
      mkInput({ title: '월간 정산', cycleType: 'MONTHLY', estimatedHours: 0.5 }),
      [
        { title: '자료 수집', assigneeIds: [members[0].id], startDate: '', endDate: '', estimatedHours: 2,
          checklist: [{ id: 'k1', text: '원장 확인', done: false }] },
        { title: '보고서 작성', assigneeIds: [members[1].id], startDate: '', endDate: '', estimatedHours: 3 },
      ],
    )
    const parentId = r.ok ? r.id : ''
    const kids = store.getState().data.tasks.filter((t) => t.parentTaskId === parentId)
    kids.forEach((k) => store.getState().completeTask(k.id, k.estimatedHours))
    return parentId
  }

  it('하위가 모두 완료되면 상위도 완료되고 실제 공수가 합산된다', () => {
    const { store } = freshStore()
    const parentId = makeDone(store, true)
    const parent = store.getState().data.tasks.find((t) => t.id === parentId)!
    expect(parent.status).toBe('DONE')
    expect(parent.actualHours).toBe(5) // 2 + 3
  })

  it('TASK를 템플릿으로 등록하면 하위 구성·체크리스트가 함께 담기고 v1 이력이 남는다', () => {
    const { store } = freshStore()
    const parentId = makeDone(store, true)
    const r = store.getState().saveTemplateFromTask(parentId)
    expect(r.ok && r.created).toBe(true)

    const tpl = store.getState().data.templates.find((t) => t.title === '월간 정산')!
    expect(tpl.version).toBe(1)
    expect(tpl.children.map((c) => c.title)).toEqual(['자료 수집', '보고서 작성'])
    expect(tpl.children[0].checklist.map((c) => c.text)).toEqual(['원장 확인'])
    expect(tpl.estimatedHours).toBe(5) // 하위 실제 공수 합
    expect(tpl.history[0]).toMatchObject({ version: 1, action: 'IMPORTED_FROM_TASK' })
    // 등록 후에는 TASK가 템플릿에 연결돼 다음엔 '반영'으로 이어진다
    expect(store.getState().data.tasks.find((t) => t.id === parentId)!.templateId).toBe(tpl.id)
  })

  it('출처 템플릿이 있으면 새 버전으로 반영되고 변경 요약이 기록된다', () => {
    const { store } = freshStore()
    const parentId = makeDone(store, true)
    store.getState().saveTemplateFromTask(parentId)
    const tplId = store.getState().data.templates.find((t) => t.title === '월간 정산')!.id

    // 하위 공수를 바꾼 뒤 다시 반영
    const kid = store.getState().data.tasks.find((t) => t.parentTaskId === parentId)!
    store.getState().updateTask(kid.id, { estimatedHours: 8 })
    store.getState().completeTask(kid.id, 8)
    const r2 = store.getState().saveTemplateFromTask(parentId)
    expect(r2).toMatchObject({ ok: true, templateId: tplId, version: 2, created: false })

    const tpl = store.getState().data.templates.find((t) => t.id === tplId)!
    expect(tpl.version).toBe(2)
    expect(tpl.history).toHaveLength(2)
    expect(tpl.history[0].action).toBe('REFINED_FROM_TASK')
    expect(tpl.history[0].changes.join(' ')).toMatch(/공수/)
  })

  it('내용이 같으면 새 버전을 만들지 않는다', () => {
    const { store } = freshStore()
    const parentId = makeDone(store, true)
    store.getState().saveTemplateFromTask(parentId)
    const r2 = store.getState().saveTemplateFromTask(parentId)
    expect(r2).toMatchObject({ ok: true, version: 1, created: false })
    expect(store.getState().data.templates.find((t) => t.title === '월간 정산')!.history).toHaveLength(1)
  })

  it('asNew면 출처가 있어도 별도 템플릿으로 등록한다', () => {
    const { store } = freshStore()
    const parentId = makeDone(store, true)
    store.getState().saveTemplateFromTask(parentId)
    store.getState().saveTemplateFromTask(parentId, { asNew: true, title: '월간 정산 (변형)' })
    const made = store.getState().data.templates.filter((t) => t.title.startsWith('월간 정산'))
    expect(made).toHaveLength(2)
  })

  it('단일 주기 업무는 템플릿으로 등록할 수 없다', () => {
    const { store } = freshStore()
    const r = store.getState().createTask(mkInput({ title: '일회성', cycleType: 'SINGLE' }))
    const id = r.ok ? r.id : ''
    expect(store.getState().saveTemplateFromTask(id)).toMatchObject({ ok: false })
  })

  it('완료 결과는 템플릿 저장 안내에 필요한 맥락을 돌려준다', () => {
    const { store } = freshStore()
    const s = store.getState()
    const r = s.createTask(mkInput({ title: '주간 점검', cycleType: 'WEEKLY' }))
    const id = r.ok ? r.id : ''
    const out = store.getState().completeTask(id, 2)
    expect(out).toMatchObject({ allDone: true, templatable: true, topTitle: '주간 점검', childCount: 0 })
    expect(out.fromTemplateId).toBeUndefined()
  })
})

describe('개선 요청 게시판', () => {
  type Store = ReturnType<typeof freshStore>['store']
  async function loginAs(store: Store, name: string) {
    const m = store.getState().data.members.find((x) => x.name === name)!
    const r = await store.getState().login(m.id)
    if (!r.ok) throw new Error(r.error)
    return m
  }

  it('createFeedback: 작성자 스냅샷과 REQUESTED 상태로 저장된다', async () => {
    const { store } = freshStore()
    await loginAs(store, '박대리')
    const r = store.getState().createFeedback({ category: 'BUG', title: '저장 오류', body: '템플릿 저장이 안 됩니다.' })
    expect(r).toMatchObject({ ok: true })
    const post = store.getState().data.feedback[0]
    expect(post).toMatchObject({
      title: '저장 오류', category: 'BUG', status: 'REQUESTED', authorName: '박대리', replies: [],
    })
    expect(post.partId).toBe(store.getState().data.currentPartId)
  })

  it('createFeedback: 제목·내용이 비면 거부하고, 로그인 없이도 거부한다', async () => {
    const { store } = freshStore()
    expect(store.getState().createFeedback({ category: 'BUG', title: 'x', body: 'y' }))
      .toMatchObject({ ok: false }) // 로그인 전
    await loginAs(store, '박대리')
    expect(store.getState().createFeedback({ category: 'BUG', title: '  ', body: 'y' })).toMatchObject({ ok: false })
    expect(store.getState().createFeedback({ category: 'BUG', title: 'x', body: '  ' })).toMatchObject({ ok: false })
  })

  it('addFeedbackReply: 답글이 작성자 스냅샷과 함께 쌓인다', async () => {
    const { store } = freshStore()
    await loginAs(store, '박대리')
    const r = store.getState().createFeedback({ category: 'IMPROVEMENT', title: '필터 추가', body: '상태 필터가 필요해요.' })
    if (!r.ok) throw new Error()
    await loginAs(store, '김파트장')
    expect(store.getState().addFeedbackReply(r.id, '다음 버전에 검토하겠습니다.')).toMatchObject({ ok: true })
    const post = store.getState().data.feedback.find((f) => f.id === r.id)!
    expect(post.replies).toHaveLength(1)
    expect(post.replies[0]).toMatchObject({ authorName: '김파트장', body: '다음 버전에 검토하겠습니다.' })
  })

  it('setFeedbackStatus: 파트장만 상태를 바꿀 수 있다', async () => {
    const { store } = freshStore()
    await loginAs(store, '박대리')
    const r = store.getState().createFeedback({ category: 'BUG', title: 'x', body: 'y' })
    if (!r.ok) throw new Error()
    expect(store.getState().setFeedbackStatus(r.id, 'PLANNED')).toMatchObject({ ok: false })
    await loginAs(store, '김파트장')
    expect(store.getState().setFeedbackStatus(r.id, 'PLANNED')).toMatchObject({ ok: true })
    expect(store.getState().data.feedback[0].status).toBe('PLANNED')
  })

  it('deleteFeedback: 작성자 본인 또는 파트장만 삭제할 수 있다', async () => {
    const { store } = freshStore()
    await loginAs(store, '박대리')
    const r = store.getState().createFeedback({ category: 'BUG', title: 'x', body: 'y' })
    if (!r.ok) throw new Error()
    await loginAs(store, '최사원')
    expect(store.getState().deleteFeedback(r.id)).toMatchObject({ ok: false })
    await loginAs(store, '박대리')
    expect(store.getState().deleteFeedback(r.id)).toMatchObject({ ok: true })
    expect(store.getState().data.feedback).toHaveLength(0)
  })

  it('deleteFeedbackReply: 답글도 작성자 또는 파트장만 지운다', async () => {
    const { store } = freshStore()
    await loginAs(store, '박대리')
    const r = store.getState().createFeedback({ category: 'BUG', title: 'x', body: 'y' })
    if (!r.ok) throw new Error()
    store.getState().addFeedbackReply(r.id, '추가 정보입니다.')
    const replyId = store.getState().data.feedback[0].replies[0].id
    await loginAs(store, '최사원')
    expect(store.getState().deleteFeedbackReply(r.id, replyId)).toMatchObject({ ok: false })
    await loginAs(store, '김파트장')
    expect(store.getState().deleteFeedbackReply(r.id, replyId)).toMatchObject({ ok: true })
    expect(store.getState().data.feedback[0].replies).toHaveLength(0)
  })
})


describe('시간대 배치(plannedStarts)', () => {
  it('setPlannedStart: 날짜별 시작 시각을 저장·교체하고 null이면 지운다', () => {
    const { store } = freshStore()
    const r = store.getState().createTask(mkInput({ title: '배치 대상' }))
    if (!r.ok) throw new Error()
    const t = () => store.getState().data.tasks.find((x) => x.id === r.id)!
    expect(store.getState().setPlannedStart(r.id, '2026-12-09', '09:00')).toMatchObject({ ok: true })
    expect(t().plannedStarts).toEqual({ '2026-12-09': '09:00' })
    store.getState().setPlannedStart(r.id, '2026-12-09', '14:30')
    expect(t().plannedStarts).toEqual({ '2026-12-09': '14:30' })
    store.getState().setPlannedStart(r.id, '2026-12-10', '08:00')
    store.getState().setPlannedStart(r.id, '2026-12-09', null)
    expect(t().plannedStarts).toEqual({ '2026-12-10': '08:00' })
    store.getState().setPlannedStart(r.id, '2026-12-10', null)
    expect(t().plannedStarts).toBeUndefined()
  })

  it('setPlannedStart: HH:mm 형식이 아니면 거부한다', () => {
    const { store } = freshStore()
    const r = store.getState().createTask(mkInput({ title: '형식 검사' }))
    if (!r.ok) throw new Error()
    expect(store.getState().setPlannedStart(r.id, '2026-12-09', '9시')).toMatchObject({ ok: false })
    expect(store.getState().setPlannedStart(r.id, '2026-12-09', '25:00')).toMatchObject({ ok: false })
    expect(store.getState().setPlannedStart('없는id', '2026-12-09', '09:00')).toMatchObject({ ok: false })
  })
})

describe('게시판 글·답글 수정 (2차 진단 M17)', () => {
  type Store = ReturnType<typeof freshStore>['store']
  async function login2(store: Store, name: string) {
    const m = store.getState().data.members.find((x) => x.name === name)!
    const r = await store.getState().login(m.id)
    if (!r.ok) throw new Error(r.error)
    return m
  }

  it('updateFeedback: 작성자 본인이 내용을 고치면 editedAt이 남는다', async () => {
    const { store } = freshStore()
    await login2(store, '박대리')
    const r = store.getState().createFeedback({ category: 'BUG', title: '원제목', body: '원본문' })
    if (!r.ok) throw new Error()
    const u = store.getState().updateFeedback(r.id, { title: '고친 제목', body: '고친 본문' })
    expect(u).toMatchObject({ ok: true })
    const post = store.getState().data.feedback[0]
    expect(post.title).toBe('고친 제목')
    expect(post.body).toBe('고친 본문')
    expect(post.editedAt).toBeDefined()
  })

  it('updateFeedback: 작성자도 파트장도 아니면 거부한다', async () => {
    const { store } = freshStore()
    await login2(store, '박대리')
    const r = store.getState().createFeedback({ category: 'BUG', title: 't', body: 'b' })
    if (!r.ok) throw new Error()
    await login2(store, '최사원')
    expect(store.getState().updateFeedback(r.id, { title: '남의 글' })).toMatchObject({ ok: false })
    await login2(store, '김파트장')
    expect(store.getState().updateFeedback(r.id, { title: '파트장 수정' })).toMatchObject({ ok: true })
  })

  it('updateFeedbackReply: 작성자 또는 파트장만 답글을 고친다', async () => {
    const { store } = freshStore()
    await login2(store, '박대리')
    const r = store.getState().createFeedback({ category: 'BUG', title: 't', body: 'b' })
    if (!r.ok) throw new Error()
    store.getState().addFeedbackReply(r.id, '원답글')
    const replyId = store.getState().data.feedback[0].replies[0].id
    await login2(store, '최사원')
    expect(store.getState().updateFeedbackReply(r.id, replyId, '변조')).toMatchObject({ ok: false })
    await login2(store, '박대리')
    expect(store.getState().updateFeedbackReply(r.id, replyId, '고친 답글')).toMatchObject({ ok: true })
    const reply = store.getState().data.feedback[0].replies[0]
    expect(reply.body).toBe('고친 답글')
    expect(reply.editedAt).toBeDefined()
  })
})

describe('importData — 업무 데이터만 병합 (이관 사고 방지)', () => {
  // 다른 서버에서 내보낸 JSON: 파트/구성원 id가 전부 다르다
  function foreignExport(store: ReturnType<typeof freshStore>['store']) {
    const base = store.getState().data
    const 박 = base.members.find((m) => m.name === '박대리')!
    return JSON.stringify({
      ...emptyData(),
      schemaVersion: base.schemaVersion,
      parts: [{ id: 'OLD-PART', name: '옛파트', createdAt: 'x' }],
      members: [
        { id: 'OLD-M1', partId: 'OLD-PART', name: '박대리', role: 'MEMBER' },
        { id: 'OLD-M2', partId: 'OLD-PART', name: '퇴사자', role: 'MEMBER' },
      ],
      settings: [{ ...base.settings[0], partId: 'OLD-PART' }],
      tasks: [
        { id: 'T-OLD-1', partId: 'OLD-PART', cycleType: 'SINGLE', title: '이관 작업',
          assigneeId: 'OLD-M1', startDate: '2026-12-07', endDate: '2026-12-11', status: 'TODO',
          estimatedHours: 2, progress: 0, checklist: [], createdAt: 'x', updatedAt: 'x' },
        { id: 'T-OLD-2', partId: 'OLD-PART', cycleType: 'SINGLE', title: '주인 잃은 작업',
          assigneeId: 'OLD-M2', startDate: '2026-12-07', endDate: '2026-12-11', status: 'TODO',
          estimatedHours: 1, progress: 0, checklist: [], createdAt: 'x', updatedAt: 'x' },
      ],
    })
  }

  it('구성원·파트·로그인 상태는 절대 덮지 않는다', () => {
    const { store } = freshStore()
    const before = store.getState().data
    const r = store.getState().importData(foreignExport(store))
    expect(r.ok).toBe(true)
    const after = store.getState().data
    expect(after.members).toEqual(before.members) // 계정 보존 — 비밀번호 초기화 사고 방지
    expect(after.parts).toEqual(before.parts)
    expect(after.currentPartId).toBe(before.currentPartId)
    expect(after.loggedInMemberId).toBe(before.loggedInMemberId)
  })

  it('가져온 TASK는 현재 파트로 들어오고, 담당자는 이름으로 잇는다', () => {
    const { store } = freshStore()
    const d = store.getState().data
    const 박 = d.members.find((m) => m.name === '박대리')!
    store.getState().importData(foreignExport(store))
    const after = store.getState().data
    const t1 = after.tasks.find((t) => t.id === 'T-OLD-1')!
    expect(t1.partId).toBe(d.currentPartId)
    expect(t1.assigneeId).toBe(박.id) // 이름 매칭
    const t2 = after.tasks.find((t) => t.id === 'T-OLD-2')!
    expect(t2.assigneeId).toBeUndefined() // 못 찾으면 미배정
  })

  it('두 번 가져와도 중복되지 않는다 (같은 id는 갱신)', () => {
    const { store } = freshStore()
    const text = foreignExport(store)
    store.getState().importData(text)
    const n1 = store.getState().data.tasks.length
    store.getState().importData(text)
    expect(store.getState().data.tasks.length).toBe(n1)
  })

  it('기존 서버 TASK는 지워지지 않는다', () => {
    const { store } = freshStore()
    const before = store.getState().data.tasks.length
    store.getState().importData(foreignExport(store))
    expect(store.getState().data.tasks.length).toBe(before + 2)
  })
})
