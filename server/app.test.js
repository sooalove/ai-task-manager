// @vitest-environment node
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { createApp } from './app.js'
import { CURRENT_DB_VERSION, dbSchemaVersion, runMigrations } from './db.js'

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

async function setup(base, employeeNo = '100001') {
  const r = await api(base, '/api/setup', {
    method: 'POST', body: { partName: '데이터파트', leaderName: '김파트장', employeeNo },
  })
  return { res: r, body: await r.json() }
}
const initialPw = (no) => `${no}1234!`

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

  it('초기 비밀번호는 사번1234! 이고 첫 로그인은 변경을 요구한다', async () => {
    const { base } = ctx
    const { body } = await setup(base, '100001')
    expect(body.mustChangePassword).toBe(true)
    const bad = await api(base, '/api/auth/login', { method: 'POST', body: { memberId: body.memberId, password: 'wrong' } })
    expect(bad.status).toBe(401)
    const ok = await api(base, '/api/auth/login', { method: 'POST', body: { memberId: body.memberId, password: initialPw('100001') } })
    expect(ok.status).toBe(200)
    const loggedIn = await ok.json()
    expect(loggedIn.mustChangePassword).toBe(true)
  })

  it('사번은 숫자 6자리여야 setup이 된다', async () => {
    const { base } = ctx
    const r = await api(base, '/api/setup', {
      method: 'POST', body: { partName: 'p', leaderName: 'l', employeeNo: '12ab56' },
    })
    expect(r.status).toBe(400)
    expect((await r.json()).error).toMatch(/숫자 6자리/)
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

describe('사번과 초기 비밀번호', () => {
  async function leaderCtx() {
    const { base } = ctx
    const { body } = await setup(base, '100001')
    return { base, leader: body, auth: { authorization: `Bearer ${body.token}` } }
  }

  it('파트장이 사번으로 구성원을 추가하면 초기 비밀번호가 자동 발급된다', async () => {
    const { base, auth } = await leaderCtx()
    const r = await api(base, '/api/members', {
      method: 'POST', headers: auth, body: { name: '박대리', employeeNo: '200002' },
    })
    expect(r.status).toBe(200)
    const made = await r.json()
    expect(made.initialPassword).toBe('2000021234!')

    const login = await api(base, '/api/auth/login', {
      method: 'POST', body: { memberId: made.memberId, password: '2000021234!' },
    })
    expect(login.status).toBe(200)
    expect((await login.json()).mustChangePassword).toBe(true)
  })

  it('사번이 중복되면 거부한다', async () => {
    const { base, auth } = await leaderCtx()
    await api(base, '/api/members', { method: 'POST', headers: auth, body: { name: '박대리', employeeNo: '200002' } })
    const dup = await api(base, '/api/members', { method: 'POST', headers: auth, body: { name: '최사원', employeeNo: '200002' } })
    expect(dup.status).toBe(409)
  })

  it('사번 형식이 틀리면 구성원을 만들지 않는다', async () => {
    const { base, auth } = await leaderCtx()
    const r = await api(base, '/api/members', { method: 'POST', headers: auth, body: { name: '박대리', employeeNo: '20002' } })
    expect(r.status).toBe(400)
    const state = await (await api(base, '/api/state', { headers: auth })).json()
    expect(state.state.members).toHaveLength(1)
  })

  it('파트원은 구성원을 추가할 수 없다', async () => {
    const { base, auth } = await leaderCtx()
    const made = await (await api(base, '/api/members', {
      method: 'POST', headers: auth, body: { name: '박대리', employeeNo: '200002' },
    })).json()
    const login = await (await api(base, '/api/auth/login', {
      method: 'POST', body: { memberId: made.memberId, password: made.initialPassword },
    })).json()
    const r = await api(base, '/api/members', {
      method: 'POST', headers: { authorization: `Bearer ${login.token}` },
      body: { name: '최사원', employeeNo: '300003' },
    })
    expect(r.status).toBe(403)
  })

  it('본인이 비밀번호를 바꾸면 강제 변경 상태가 풀린다', async () => {
    const { base, auth } = await leaderCtx()
    const made = await (await api(base, '/api/members', {
      method: 'POST', headers: auth, body: { name: '박대리', employeeNo: '200002' },
    })).json()
    const login = await (await api(base, '/api/auth/login', {
      method: 'POST', body: { memberId: made.memberId, password: made.initialPassword },
    })).json()
    const myAuth = { authorization: `Bearer ${login.token}` }

    const ok = await api(base, '/api/members/password', {
      method: 'POST', headers: myAuth, body: { memberId: made.memberId, password: 'newsecret123' },
    })
    expect(ok.status).toBe(200)
    const state = await (await api(base, '/api/state', { headers: myAuth })).json()
    expect(state.mustChangePassword).toBe(false)
  })

  it('초기 비밀번호 그대로 또는 8자 미만으로는 바꿀 수 없다', async () => {
    const { base, auth } = await leaderCtx()
    const made = await (await api(base, '/api/members', {
      method: 'POST', headers: auth, body: { name: '박대리', employeeNo: '200002' },
    })).json()
    const login = await (await api(base, '/api/auth/login', {
      method: 'POST', body: { memberId: made.memberId, password: made.initialPassword },
    })).json()
    const myAuth = { authorization: `Bearer ${login.token}` }

    const same = await api(base, '/api/members/password', {
      method: 'POST', headers: myAuth, body: { memberId: made.memberId, password: made.initialPassword },
    })
    expect(same.status).toBe(400)
    expect((await same.json()).error).toMatch(/초기 비밀번호/)

    const short = await api(base, '/api/members/password', {
      method: 'POST', headers: myAuth, body: { memberId: made.memberId, password: 'short12' },
    })
    expect(short.status).toBe(400)
  })

  it('파트장 초기화는 사번1234!로 되돌리고 그 사람 세션을 끊는다', async () => {
    const { base, auth } = await leaderCtx()
    const made = await (await api(base, '/api/members', {
      method: 'POST', headers: auth, body: { name: '박대리', employeeNo: '200002' },
    })).json()
    const login = await (await api(base, '/api/auth/login', {
      method: 'POST', body: { memberId: made.memberId, password: made.initialPassword },
    })).json()
    const myAuth = { authorization: `Bearer ${login.token}` }
    await api(base, '/api/members/password', { method: 'POST', headers: myAuth, body: { memberId: made.memberId, password: 'newsecret123' } })

    const reset = await api(base, '/api/members/password', { method: 'POST', headers: auth, body: { memberId: made.memberId } })
    expect(reset.status).toBe(200)
    expect((await reset.json()).initialPassword).toBe('2000021234!')
    // 기존 세션 종료
    expect((await api(base, '/api/state', { headers: myAuth })).status).toBe(401)
    // 초기 비밀번호로 다시 로그인 → 또 변경 요구
    const again = await (await api(base, '/api/auth/login', {
      method: 'POST', body: { memberId: made.memberId, password: '2000021234!' },
    })).json()
    expect(again.mustChangePassword).toBe(true)
  })

  it('남의 비밀번호는 파트장이 아니면 건드릴 수 없다', async () => {
    const { base, auth } = await leaderCtx()
    const park = await (await api(base, '/api/members', { method: 'POST', headers: auth, body: { name: '박대리', employeeNo: '200002' } })).json()
    const choi = await (await api(base, '/api/members', { method: 'POST', headers: auth, body: { name: '최사원', employeeNo: '300003' } })).json()
    const login = await (await api(base, '/api/auth/login', { method: 'POST', body: { memberId: park.memberId, password: park.initialPassword } })).json()
    const r = await api(base, '/api/members/password', {
      method: 'POST', headers: { authorization: `Bearer ${login.token}` },
      body: { memberId: choi.memberId, password: 'hacked12345' },
    })
    expect(r.status).toBe(403)
  })

  it('파트장이 사번을 바꾸면 초기 비밀번호도 새 사번 기준으로 다시 발급된다', async () => {
    const { base, auth } = await leaderCtx()
    const made = await (await api(base, '/api/members', { method: 'POST', headers: auth, body: { name: '박대리', employeeNo: '200002' } })).json()
    const r = await api(base, '/api/members/employee-no', {
      method: 'POST', headers: auth, body: { memberId: made.memberId, employeeNo: '209999' },
    })
    expect(r.status).toBe(200)
    const login = await api(base, '/api/auth/login', { method: 'POST', body: { memberId: made.memberId, password: '2099991234!' } })
    expect(login.status).toBe(200)
  })

  it('ops로 들어오는 사번도 형식을 검사한다', async () => {
    const { base, auth } = await leaderCtx()
    const r = await api(base, '/api/ops', {
      method: 'POST', headers: auth,
      body: { ops: [{ op: 'upsert', collection: 'members', id: 'x', data: { id: 'x', name: '이상', employeeNo: 'abc' } }] },
    })
    expect(r.status).toBe(400)
  })

  it('로그아웃하면 토큰이 무효가 된다', async () => {
    const { base, auth } = await leaderCtx()
    await api(base, '/api/auth/logout', { method: 'POST', headers: auth })
    expect((await api(base, '/api/state', { headers: auth })).status).toBe(401)
  })
})

describe('개선 요청 게시판(feedback) 컬렉션', () => {
  it('feedback 연산이 저장되고 /api/state로 내려온다', async () => {
    const { base } = ctx
    const { body } = await setup(base)
    const auth = { authorization: `Bearer ${body.token}` }
    const post = {
      id: 'f1', partId: body.partId, category: 'BUG', title: '저장 오류',
      body: '템플릿 저장 시 오류가 납니다.', status: 'REQUESTED',
      authorId: body.memberId, authorName: '김파트장', replies: [],
      createdAt: '2026-12-08T00:00:00.000Z', updatedAt: '2026-12-08T00:00:00.000Z',
    }
    const r = await api(base, '/api/ops', {
      method: 'POST', headers: auth,
      body: { ops: [{ op: 'upsert', collection: 'feedback', id: post.id, data: post }] },
    })
    expect(r.status).toBe(200)
    const state = await (await api(base, '/api/state', { headers: auth })).json()
    expect(state.state.feedback).toEqual([post])
  })
})

describe('DB 스키마 버전 관리', () => {
  it('openDb가 현재 스키마 버전을 기록한다', () => {
    expect(dbSchemaVersion(ctx.db)).toBe(CURRENT_DB_VERSION)
  })

  it('마이그레이션 재실행은 멱등이다', () => {
    expect(() => runMigrations(ctx.db)).not.toThrow()
    expect(dbSchemaVersion(ctx.db)).toBe(CURRENT_DB_VERSION)
  })

  it('버전 기록이 없는 기존 DB도 데이터 손실 없이 버전이 매겨진다', () => {
    const { db } = ctx
    db.prepare('INSERT INTO entities (collection, id, data, updated_at) VALUES (?, ?, ?, ?)')
      .run('tasks', 't-keep', '{"id":"t-keep"}', '2026-01-01')
    db.prepare("DELETE FROM meta WHERE key = 'dbSchemaVersion'").run()
    expect(dbSchemaVersion(db)).toBe(0)
    runMigrations(db)
    expect(dbSchemaVersion(db)).toBe(CURRENT_DB_VERSION)
    expect(db.prepare("SELECT id FROM entities WHERE id = 't-keep'").get()).toBeTruthy()
  })
})
