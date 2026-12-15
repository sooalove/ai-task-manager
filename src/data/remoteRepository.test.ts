import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyData } from './repository'
import type { AppData } from './repository'
import { diffState, mergeState, RemoteRepository } from './remoteRepository'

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

// ── 2차 진단 반영: 전송 중 편집 보호 · 경량 폴링 · 충돌 ──────────────

const fullTask = (id: string, title: string, updatedAt = 'u1') => ({
  id, partId: 'p1', cycleType: 'SINGLE' as const, title,
  startDate: '2026-12-07', endDate: '2026-12-11', status: 'TODO' as const,
  estimatedHours: 1, progress: 0, checklist: [], createdAt: 'c1', updatedAt,
})
const res = (value: unknown) => ({ ok: true, status: 200, json: async () => value })

describe('diffState — 낙관적 잠금 기준값', () => {
  it('기존 행을 고친 upsert에는 이전 updatedAt이 baseUpdatedAt으로 실린다', () => {
    const prev = { ...emptyData(), tasks: [fullTask('t1', 'v1', 'a')] }
    const next = { ...prev, tasks: [fullTask('t1', 'v2', 'b')] }
    const ops = diffState(prev, next)
    expect(ops[0]).toMatchObject({ op: 'upsert', id: 't1', baseUpdatedAt: 'a' })
  })

  it('새 행에는 baseUpdatedAt이 없다', () => {
    const next = { ...emptyData(), tasks: [fullTask('t1', 'v1')] }
    const ops = diffState(emptyData(), next)
    expect('baseUpdatedAt' in ops[0]).toBe(false)
  })
})

describe('RemoteRepository — 전송·폴링 동작', () => {
  afterEach(() => vi.unstubAllGlobals())

  function wire(handlers: { onOps?: (body: unknown) => unknown; onVersion?: () => unknown; onState?: () => unknown }) {
    const sent: Array<{ ops: Array<Record<string, unknown>> }> = []
    const pending: Array<(v: unknown) => void> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/version')) return res(handlers.onVersion?.() ?? { version: 1 })
      if (url.endsWith('/api/ops')) {
        const body = JSON.parse(String(init?.body))
        sent.push(body)
        const v = handlers.onOps?.(body)
        if (v === 'HOLD') return new Promise((r) => pending.push(r as (v: unknown) => void))
        return res(v)
      }
      if (url.endsWith('/api/state')) return res(handlers.onState?.() ?? { version: 1, memberId: 'm1', state: {} })
      throw new Error(`unexpected fetch: ${url}`)
    }))
    return { sent, release: (v: unknown) => pending.shift()?.(res(v)) }
  }

  it('flush 왕복 중 입력한 변경은 응답으로 덮이지 않고 다음 전송에 실린다', async () => {
    const t1 = fullTask('t1', 'v1', 'a')
    let hold = true
    const { sent, release } = wire({
      onState: () => ({ version: 1, memberId: 'm1', state: { tasks: [t1] } }),
      onOps: () => (hold ? 'HOLD' : { version: 3, state: { tasks: [fullTask('t1', 'v3', 'c')] } }),
    })
    const repo = new RemoteRepository({ token: 'tk', debounceMs: 9_999_999 })
    const data = await repo.prime({})
    repo.save({ ...data, tasks: [fullTask('t1', 'v2', 'b')] })
    const flushing = repo.flush()
    // 서버 왕복 사이에 사용자가 더 입력했다
    repo.save({ ...data, tasks: [fullTask('t1', 'v3', 'c')] })
    release({ version: 2, state: { tasks: [fullTask('t1', 'v2', 'b')] } })
    await flushing
    expect((repo.load()!.tasks[0] as { title: string }).title).toBe('v3') // 내 입력이 살아 있다
    hold = false
    await repo.flush() // 다음 전송에 자동으로 실린다
    expect(sent).toHaveLength(2)
    expect((sent[1].ops[0] as { data: { title: string } }).data.title).toBe('v3')
  })

  it('서버가 conflicts를 주면 통지하고 서버 값으로 갱신된다', async () => {
    const t1 = fullTask('t1', 'v1', 'a')
    const onConflict = vi.fn()
    wire({
      onState: () => ({ version: 1, memberId: 'm1', state: { tasks: [t1] } }),
      onOps: () => ({
        version: 2, conflicts: [{ collection: 'tasks', id: 't1' }],
        state: { tasks: [fullTask('t1', '상대방 수정', 'z')] },
      }),
    })
    const repo = new RemoteRepository({ token: 'tk', debounceMs: 9_999_999, onConflict })
    const data = await repo.prime({})
    repo.save({ ...data, tasks: [fullTask('t1', '늦은 수정', 'b')] })
    await repo.flush()
    expect(onConflict).toHaveBeenCalledWith(1)
    expect((repo.load()!.tasks[0] as { title: string }).title).toBe('상대방 수정')
  })

  it('pull은 버전이 그대로면 상태 본문을 받지 않는다', async () => {
    let stateCalls = 0
    wire({
      onVersion: () => ({ version: 1 }),
      onState: () => { stateCalls += 1; return { version: 1, memberId: 'm1', state: {} } },
    })
    const repo = new RemoteRepository({ token: 'tk' })
    await repo.prime({})
    expect(stateCalls).toBe(1) // prime
    await repo.pull()
    await repo.pull()
    expect(stateCalls).toBe(1) // 버전 동일 — 본문 요청 없음
  })

  it('pull은 버전이 다를 때만 상태를 받아온다', async () => {
    let version = 1
    let stateCalls = 0
    wire({
      onVersion: () => ({ version }),
      onState: () => { stateCalls += 1; return { version, memberId: 'm1', state: { tasks: [fullTask('t1', `v${version}`)] } } },
    })
    const repo = new RemoteRepository({ token: 'tk' })
    await repo.prime({})
    version = 2
    await repo.pull()
    expect(stateCalls).toBe(2)
    expect((repo.load()!.tasks[0] as { title: string }).title).toBe('v2')
  })
})

describe('diffState — 공동 편집용 공통 출발점(base)', () => {
  it('기존 TASK를 고친 upsert에는 이전 문서 전체가 base로 실린다 (서버 3-way 병합용)', () => {
    const prev = { ...emptyData(), tasks: [fullTask('t1', 'v1', 'a')] }
    const next = { ...prev, tasks: [fullTask('t1', 'v2', 'b')] }
    const ops = diffState(prev, next)
    expect(ops[0].base).toEqual(fullTask('t1', 'v1', 'a'))
  })

  it('TASK가 아닌 컬렉션에는 base를 싣지 않는다 (전송량 절약)', () => {
    const f = { id: 'f1', partId: 'p1', category: 'BUG', title: 'x', body: 'b', status: 'REQUESTED', authorName: 'a', replies: [], createdAt: 'c', updatedAt: 'a' }
    const prev = { ...emptyData(), feedback: [f] }
    const next = { ...prev, feedback: [{ ...f, body: 'b2', updatedAt: 'b' }] }
    const ops = diffState(prev as never, next as never)
    expect('base' in ops[0]).toBe(false)
  })
})

describe('RemoteRepository — 실시간 수신 (SSE)', () => {
  afterEach(() => vi.unstubAllGlobals())

  class FakeEventSource {
    static last: FakeEventSource | null = null
    onmessage: ((e: { data: string }) => void) | null = null
    closed = false
    constructor(public url: string) { FakeEventSource.last = this }
    close() { this.closed = true }
  }

  it('startLive는 토큰을 실은 이벤트 스트림을 열고, 새 버전이 오면 즉시 당겨 받는다', async () => {
    vi.stubGlobal('EventSource', FakeEventSource)
    let stateCalls = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/api/version')) return res({ version: 2 })
      if (url.includes('/api/state')) {
        stateCalls += 1
        return res({ version: stateCalls === 1 ? 1 : 2, memberId: 'm1', state: { tasks: [] } })
      }
      throw new Error(`unexpected fetch: ${url}`)
    }))
    const repo = new RemoteRepository({ token: 'tk', debounceMs: 9_999_999 })
    await repo.prime({})
    repo.startLive()
    const es = FakeEventSource.last!
    expect(es.url).toContain('/api/events?token=tk')
    es.onmessage!({ data: JSON.stringify({ version: 2 }) })
    await new Promise((r) => setTimeout(r, 0))
    expect(stateCalls).toBe(2) // prime + 이벤트로 당긴 것

    es.onmessage!({ data: JSON.stringify({ version: 2 }) }) // 같은 버전은 무시
    await new Promise((r) => setTimeout(r, 0))
    expect(stateCalls).toBe(2)

    repo.stopLive()
    expect(es.closed).toBe(true)
  })

  it('EventSource가 없는 환경에서는 startLive가 조용히 넘어간다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res({ version: 1, memberId: 'm1', state: {} })))
    const repo = new RemoteRepository({ token: 'tk' })
    await repo.prime({})
    expect(() => repo.startLive()).not.toThrow()
  })
})
