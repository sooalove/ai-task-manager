import { describe, expect, it } from 'vitest'
import { emptyData } from './repository'
import type { AppData } from './repository'
import { diffState, mergeState } from './remoteRepository'

const base = (): AppData => ({
  ...emptyData(),
  parts: [{ id: 'p1', name: '데이터파트', createdAt: '' }],
  members: [{ id: 'm1', partId: 'p1', name: '김파트장', role: 'LEADER' }],
})

const task = (id: string, title: string) => ({
  id, partId: 'p1', cycleType: 'SINGLE' as const, title,
  startDate: '2026-12-07', endDate: '2026-12-11', status: 'TODO' as const,
  estimatedHours: 1, progress: 0, checklist: [], createdAt: '', updatedAt: '',
})

describe('diffState — 바뀐 항목만 추려낸다', () => {
  it('첫 전송은 모든 항목을 upsert한다', () => {
    const ops = diffState(null, base())
    expect(ops.map((o) => `${o.op}:${o.collection}:${o.id}`)).toEqual([
      'upsert:parts:p1', 'upsert:members:m1',
    ])
  })

  it('바뀐 항목만 보낸다 — 손대지 않은 것은 제외', () => {
    const prev = { ...base(), tasks: [task('t1', 'A'), task('t2', 'B')] }
    const next = { ...prev, tasks: [task('t1', 'A'), task('t2', 'B 수정')] }
    const ops = diffState(prev, next)
    expect(ops).toHaveLength(1)
    expect(ops[0]).toMatchObject({ op: 'upsert', collection: 'tasks', id: 't2' })
  })

  it('삭제를 delete 연산으로 만든다', () => {
    const prev = { ...base(), tasks: [task('t1', 'A'), task('t2', 'B')] }
    const next = { ...prev, tasks: [task('t1', 'A')] }
    expect(diffState(prev, next)).toEqual([{ op: 'delete', collection: 'tasks', id: 't2' }])
  })

  it('변경이 없으면 아무것도 보내지 않는다', () => {
    const prev = { ...base(), tasks: [task('t1', 'A')] }
    expect(diffState(prev, { ...prev, tasks: [task('t1', 'A')] })).toEqual([])
  })

  it('설정은 partId를 식별자로 쓴다', () => {
    const prev = base()
    const next = {
      ...prev,
      settings: [{ ...emptyData().settings[0], partId: 'p1', standardDailyHours: 8 } as never],
    }
    const ops = diffState(prev, next as AppData)
    expect(ops[0]).toMatchObject({ collection: 'settings', id: 'p1', op: 'upsert' })
  })

  it('feedback(개선 요청 게시판) 변경도 연산으로 만든다', () => {
    const prev = base()
    const post = {
      id: 'f1', partId: 'p1', category: 'BUG', title: '오류 신고', body: '저장이 안 됩니다',
      status: 'REQUESTED', authorId: 'm1', authorName: '김파트장', replies: [],
      createdAt: '', updatedAt: '',
    }
    const next = { ...prev, feedback: [post] } as AppData
    expect(diffState(prev, next)).toEqual([
      { op: 'upsert', collection: 'feedback', id: 'f1', data: post },
    ])
  })

  it('세션 필드(로그인 정보)는 동기화 대상이 아니다', () => {
    const prev = base()
    const next = { ...prev, loggedInMemberId: 'm1', currentMemberId: 'm1', currentPartId: 'p1' }
    expect(diffState(prev, next)).toEqual([])
  })
})

describe('mergeState — 서버 상태 + 이 브라우저 세션', () => {
  it('서버가 준 공유 데이터에 내 로그인 정보를 얹는다', () => {
    const merged = mergeState(
      { parts: base().parts, members: base().members, tasks: [task('t1', 'A')] },
      { loggedInMemberId: 'm1', currentMemberId: 'm1', currentPartId: 'p1' },
    )
    expect(merged.tasks).toHaveLength(1)
    expect(merged.loggedInMemberId).toBe('m1')
    expect(merged.templates).toEqual([]) // 서버가 안 준 컬렉션도 빈 배열로 채운다
  })

  it('다른 사람의 세션이 섞여 들어오지 않는다', () => {
    const merged = mergeState(
      { members: base().members, loggedInMemberId: '남의계정' } as never,
      { loggedInMemberId: 'm1' },
    )
    expect(merged.loggedInMemberId).toBe('m1')
  })
})
