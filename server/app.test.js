// @vitest-environment node
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { createApp } from './app.js'

let ctx
async function start() {
  const { server, db } = createApp({ dbFile: ':memory:' })
  await new Promise((r) => server.listen(0, r))
  const base = `http://127.0.0.1:${server.address().port}`
  return { server, db, base }
}
const api = (base, path, opts = {}) => fetch(`${base}${path}`, {
  ...opts,
  headers: { 'content-type': 'application/json', ...(opts.headers ?? {}) },
  body: opts.body ? JSON.stringify(opts.body) : undefined,
})

beforeEach(async () => { ctx = await start() })
afterEach(async () => { await new Promise((r) => ctx.server.close(r)) })

async function setup(base, password = 'pw1234') {
  const r = await api(base, '/api/setup', {
    method: 'POST', body: { partName: '데이터파트', leaderName: '김파트장', password },
  })
  return { res: r, body: await r.json() }
}

describe('서버 초기화와 로그인', () => {
  it('빈 서버는 setup으로 파트·파트장을 만들고 토큰을 준다', async () => {
    const { base } = ctx
    expect((await (await api(base, '/api/health')).json()).empty).toBe(true)
    const { res, body } = await setup(base)
    expect(res.status).toBe(200)
    expect(body.token).toHaveLength(64)
    expect((await (await api(base, '/api/health')).json()).empty).toBe(false)
  })

  it('이미 초기화된 서버는 setup을 거부한다', async () => {
    const { base } = ctx
    await setup(base)
    const again = await setup(base)
    expect(again.res.status).toBe(409)
  })

  it('비밀번호가 맞아야 로그인된다', async () => {
    const { base } = ctx
    const { body } = await setup(base, 'secret1')
    const bad = await api(base, '/api/auth/login', { method: 'POST', body: { memberId: body.memberId, password: 'wrong' } })
    expect(bad.status).toBe(401)
    const ok = await api(base, '/api/auth/login', { method: 'POST', body: { memberId: body.memberId, password: 'secret1' } })
    expect(ok.status).toBe(200)
    expect((await ok.json()).token).toBeDefined()
  })

  it('토큰 없이는 상태를 읽을 수 없다', async () => {
    const { base } = ctx
    await setup(base)
    expect((await api(base, '/api/state')).status).toBe(401)
  })

  it('비밀번호 해시는 응답에 나가지 않는다', async () => {
    const { base } = ctx
    const { body } = await setup(base)
    const state = await (await api(base, '/api/state', { headers: { authorization: `Bearer ${body.token}` } })).json()
    const me = state.state.members[0]
    expect(me.passwordHash).toBeUndefined()
    expect(me.hasPassword).toBe(true)
    expect(JSON.stringify(state)).not.toMatch(/salt|scrypt/)
  })
})

describe('공유 상태 동기화', () => {
  it('변경분(ops)만 보내 저장하고, 다른 사람이 읽을 수 있다', async () => {
    const { base } = ctx
    const { body } = await setup(base)
    const auth = { authorization: `Bearer ${body.token}` }
    const task = { id: 't1', partId: body.partId, title: '주간 보고', cycleType: 'WEEKLY', status: 'TODO' }
    const r = await api(base, '/api/ops', {
      method: 'POST', headers: auth,
      body: { ops: [{ op: 'upsert', collection: 'tasks', id: 't1', data: task }] },
    })
    expect(r.status).toBe(200)
    const saved = await r.json()
    expect(saved.version).toBe(2) // setup이 1
    expect(saved.state.tasks).toEqual([task])

    const reread = await (await api(base, '/api/state', { headers: auth })).json()
    expect(reread.state.tasks[0].title).toBe('주간 보고')
  })

  it('서로 다른 항목을 고친 두 변경이 모두 남는다', async () => {
    const { base } = ctx
    const { body } = await setup(base)
    const auth = { authorization: `Bearer ${body.token}` }
    const mk = (id, title) => ({ ops: [{ op: 'upsert', collection: 'tasks', id, data: { id, title } }] })
    await api(base, '/api/ops', { method: 'POST', headers: auth, body: mk('a', 'A안') })
    const after = await (await api(base, '/api/ops', { method: 'POST', headers: auth, body: mk('b', 'B안') })).json()
    expect(after.state.tasks.map((t) => t.title).sort()).toEqual(['A안', 'B안'])
  })

  it('삭제 연산이 반영된다', async () => {
    const { base } = ctx
    const { body } = await setup(base)
    const auth = { authorization: `Bearer ${body.token}` }
    await api(base, '/api/ops', { method: 'POST', headers: auth, body: { ops: [{ op: 'upsert', collection: 'tasks', id: 'x', data: { id: 'x' } }] } })
    const after = await (await api(base, '/api/ops', { method: 'POST', headers: auth, body: { ops: [{ op: 'delete', collection: 'tasks', id: 'x' }] } })).json()
    expect(after.state.tasks).toEqual([])
  })

  it('알 수 없는 컬렉션은 거부하고 아무것도 바꾸지 않는다', async () => {
    const { base } = ctx
    const { body } = await setup(base)
    const auth = { authorization: `Bearer ${body.token}` }
    const r = await api(base, '/api/ops', {
      method: 'POST', headers: auth,
      body: { ops: [{ op: 'upsert', collection: 'evil', id: 'x', data: {} }] },
    })
    expect(r.status).toBe(400)
    const state = await (await api(base, '/api/state', { headers: auth })).json()
    expect(state.version).toBe(1) // setup 이후 그대로
  })
})

describe('비밀번호 관리', () => {
  it('파트장은 파트원 비밀번호를 설정하고 그 세션을 끊는다', async () => {
    const { base } = ctx
    const { body } = await setup(base)
    const auth = { authorization: `Bearer ${body.token}` }
    const memberId = 'm2'
    await api(base, '/api/ops', {
      method: 'POST', headers: auth,
      body: { ops: [{ op: 'upsert', collection: 'members', id: memberId, data: { id: memberId, partId: body.partId, name: '박대리', role: 'MEMBER' } }] },
    })
    // 비밀번호 전에는 로그인 불가
    expect((await api(base, '/api/auth/login', { method: 'POST', body: { memberId, password: 'x' } })).status).toBe(403)

    await api(base, '/api/members/password', { method: 'POST', headers: auth, body: { memberId, password: 'init1234' } })
    const login = await api(base, '/api/auth/login', { method: 'POST', body: { memberId, password: 'init1234' } })
    expect(login.status).toBe(200)
    const memberToken = (await login.json()).token

    // 파트장이 초기화하면 기존 세션이 끊긴다
    await api(base, '/api/members/password', { method: 'POST', headers: auth, body: { memberId, password: 'reset999' } })
    const afterReset = await api(base, '/api/state', { headers: { authorization: `Bearer ${memberToken}` } })
    expect(afterReset.status).toBe(401)
  })

  it('남의 비밀번호는 파트장이 아니면 바꿀 수 없다', async () => {
    const { base } = ctx
    const { body } = await setup(base)
    const leaderAuth = { authorization: `Bearer ${body.token}` }
    await api(base, '/api/ops', {
      method: 'POST', headers: leaderAuth,
      body: { ops: [
        { op: 'upsert', collection: 'members', id: 'm2', data: { id: 'm2', partId: body.partId, name: '박대리', role: 'MEMBER' } },
        { op: 'upsert', collection: 'members', id: 'm3', data: { id: 'm3', partId: body.partId, name: '최사원', role: 'MEMBER' } },
      ] },
    })
    await api(base, '/api/members/password', { method: 'POST', headers: leaderAuth, body: { memberId: 'm2', password: 'pw2222' } })
    const m2 = await (await api(base, '/api/auth/login', { method: 'POST', body: { memberId: 'm2', password: 'pw2222' } })).json()
    const r = await api(base, '/api/members/password', {
      method: 'POST', headers: { authorization: `Bearer ${m2.token}` }, body: { memberId: 'm3', password: 'hack1234' },
    })
    expect(r.status).toBe(403)
  })

  it('로그아웃하면 토큰이 무효가 된다', async () => {
    const { base } = ctx
    const { body } = await setup(base)
    const auth = { authorization: `Bearer ${body.token}` }
    await api(base, '/api/auth/logout', { method: 'POST', headers: auth })
    expect((await api(base, '/api/state', { headers: auth })).status).toBe(401)
  })
})
