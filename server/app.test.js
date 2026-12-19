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
    const task = {
      id: 't1', partId: body.partId, title: '주간 보고', cycleType: 'WEEKLY', status: 'TODO',
      startDate: '2026-12-07', endDate: '2026-12-11', estimatedHours: 2, progress: 0, checklist: [],
    }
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
    const mk = (id, title) => ({ ops: [{ op: 'upsert', collection: 'tasks', id, data: {
      id, title, partId: body.partId, startDate: '2026-12-07', endDate: '2026-12-11',
      status: 'TODO', estimatedHours: 1, progress: 0, checklist: [],
    } }] })
    await api(base, '/api/ops', { method: 'POST', headers: auth, body: mk('a', 'A안') })
    const after = await (await api(base, '/api/ops', { method: 'POST', headers: auth, body: mk('b', 'B안') })).json()
    expect(after.state.tasks.map((t) => t.title).sort()).toEqual(['A안', 'B안'])
  })

  it('삭제 연산이 반영된다', async () => {
    const { base } = ctx
    const { body } = await setup(base)
    const auth = { authorization: `Bearer ${body.token}` }
    await api(base, '/api/ops', { method: 'POST', headers: auth, body: { ops: [{ op: 'upsert', collection: 'tasks', id: 'x', data: {
      id: 'x', partId: body.partId, title: '지울 일', startDate: '2026-12-07', endDate: '2026-12-11',
      status: 'TODO', estimatedHours: 1, progress: 0, checklist: [],
    } }] } })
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

// ── 2차 진단 반영: 서버 인가·검증·세션·효율 ──────────────────────────

async function teamCtx() {
  const { base } = ctx
  const { body: leader } = await setup(base, '100001')
  const lAuth = { authorization: `Bearer ${leader.token}` }
  const made = await (await api(base, '/api/members', {
    method: 'POST', headers: lAuth, body: { name: '박대리', employeeNo: '200002' },
  })).json()
  const login = await (await api(base, '/api/auth/login', {
    method: 'POST', body: { memberId: made.memberId, password: initialPw('200002') },
  })).json()
  const mAuth = { authorization: `Bearer ${login.token}` }
  return { base, leader, lAuth, memberId: made.memberId, mAuth, memberToken: login.token }
}
const ops = (base, headers, list) =>
  api(base, '/api/ops', { method: 'POST', headers, body: { ops: list } })
const stateOf = async (base, headers) =>
  (await (await api(base, '/api/state', { headers })).json()).state

describe('서버 인가 — 파트원이 넘볼 수 없는 것', () => {
  it('파트원은 members를 쓸 수 없다 (role 자기승격·파트장 삭제 403)', async () => {
    const { base, leader, lAuth, memberId, mAuth } = await teamCtx()
    const me = (await stateOf(base, lAuth)).members.find((m) => m.id === memberId)
    const up = await ops(base, mAuth, [{ op: 'upsert', collection: 'members', id: memberId, data: { ...me, role: 'LEADER' } }])
    expect(up.status).toBe(403)
    const del = await ops(base, mAuth, [{ op: 'delete', collection: 'members', id: leader.memberId }])
    expect(del.status).toBe(403)
    // 파트장 계정은 살아 있다
    expect((await api(base, '/api/state', { headers: lAuth })).status).toBe(200)
  })

  it('파트원은 settings·parts를 쓸 수 없다', async () => {
    const { base, leader, mAuth } = await teamCtx()
    const s = await ops(base, mAuth, [{ op: 'upsert', collection: 'settings', id: leader.partId, data: { partId: leader.partId, standardDailyHours: 1 } }])
    expect(s.status).toBe(403)
    const p = await ops(base, mAuth, [{ op: 'upsert', collection: 'parts', id: leader.partId, data: { id: leader.partId, name: '탈취' } }])
    expect(p.status).toBe(403)
  })

  it('파트원은 다른 파트 partId를 위조해 쓸 수 없다', async () => {
    const { base, mAuth } = await teamCtx()
    const r = await ops(base, mAuth, [{ op: 'upsert', collection: 'tasks', id: 't-x', data: {
      id: 't-x', partId: '남의파트', title: '위조', startDate: '2026-12-01', endDate: '2026-12-02',
      status: 'TODO', estimatedHours: 1, progress: 0, checklist: [],
    } }])
    expect(r.status).toBe(403)
  })

  it('게시판 작성자는 서버가 토큰 기준으로 강제한다 (사칭 차단)', async () => {
    const { base, leader, lAuth, memberId, mAuth } = await teamCtx()
    const r = await ops(base, mAuth, [{ op: 'upsert', collection: 'feedback', id: 'f1', data: {
      id: 'f1', partId: leader.partId, category: 'BUG', title: '사칭', body: '본문',
      status: 'APPLIED', authorId: leader.memberId, authorName: '김파트장', replies: [],
      createdAt: 'x', updatedAt: 'x',
    } }])
    expect(r.status).toBe(200)
    const f = (await stateOf(base, lAuth)).feedback[0]
    expect(f.authorId).toBe(memberId) // 사칭 불가
    expect(f.status).toBe('REQUESTED') // 신규 글 상태 강제
  })

  it('게시판 상태 변경은 파트장만 — 작성자 본인도 내용만 고칠 수 있다', async () => {
    const { base, leader, lAuth, memberId, mAuth } = await teamCtx()
    await ops(base, mAuth, [{ op: 'upsert', collection: 'feedback', id: 'f1', data: {
      id: 'f1', partId: leader.partId, category: 'BUG', title: '글', body: '본문',
      status: 'REQUESTED', authorId: memberId, authorName: '박대리', replies: [],
      createdAt: 'x', updatedAt: 'x',
    } }])
    const cur = (await stateOf(base, lAuth)).feedback[0]
    // 작성자가 status만 APPLIED로 → 유지(강제)되고 내용 수정은 반영
    await ops(base, mAuth, [{ op: 'upsert', collection: 'feedback', id: 'f1', data: { ...cur, title: '고친 글', status: 'APPLIED' } }])
    let f = (await stateOf(base, lAuth)).feedback[0]
    expect(f.title).toBe('고친 글')
    expect(f.status).toBe('REQUESTED')
    // 파트장은 상태 변경 가능
    await ops(base, lAuth, [{ op: 'upsert', collection: 'feedback', id: 'f1', data: { ...f, status: 'PLANNED' } }])
    f = (await stateOf(base, lAuth)).feedback[0]
    expect(f.status).toBe('PLANNED')
  })

  it('남의 글은 내용 수정·삭제 불가, 답글 추가는 가능 (작성자 강제)', async () => {
    const { base, leader, lAuth, memberId, mAuth } = await teamCtx()
    // 파트장이 글 작성
    await ops(base, lAuth, [{ op: 'upsert', collection: 'feedback', id: 'f2', data: {
      id: 'f2', partId: leader.partId, category: 'IMPROVEMENT', title: '파트장 글', body: 'b',
      status: 'REQUESTED', authorId: leader.memberId, authorName: '김파트장', replies: [],
      createdAt: 'x', updatedAt: 'x',
    } }])
    const cur = (await stateOf(base, lAuth)).feedback[0]
    // 파트원이 본문 변조 시도 → 403
    const tamper = await ops(base, mAuth, [{ op: 'upsert', collection: 'feedback', id: 'f2', data: { ...cur, body: '변조' } }])
    expect(tamper.status).toBe(403)
    // 파트원이 삭제 시도 → 403
    expect((await ops(base, mAuth, [{ op: 'delete', collection: 'feedback', id: 'f2' }])).status).toBe(403)
    // 답글 추가는 허용 + 작성자 강제
    const withReply = { ...cur, replies: [{ id: 'r1', authorId: leader.memberId, authorName: '김파트장', body: '답글', createdAt: 'x' }] }
    expect((await ops(base, mAuth, [{ op: 'upsert', collection: 'feedback', id: 'f2', data: withReply }])).status).toBe(200)
    const f = (await stateOf(base, lAuth)).feedback[0]
    expect(f.replies[0].authorId).toBe(memberId)
  })

  it('settings는 부분 문서를 보내도 기존 필드가 보존된다 (서버측 병합)', async () => {
    const { base, leader, lAuth } = await teamCtx()
    await ops(base, lAuth, [{ op: 'upsert', collection: 'settings', id: leader.partId, data: {
      partId: leader.partId, standardDailyHours: 8, hourUnit: 0.5, holidays: ['2026-01-01'],
    } }])
    await ops(base, lAuth, [{ op: 'upsert', collection: 'settings', id: leader.partId, data: {
      partId: leader.partId, standardDailyHours: 9,
    } }])
    const s = (await stateOf(base, lAuth)).settings[0]
    expect(s.standardDailyHours).toBe(9)
    expect(s.hourUnit).toBe(0.5)
    expect(s.holidays).toEqual(['2026-01-01'])
  })

  it('tasks 필수 필드가 빠지면 400', async () => {
    const { base, leader, lAuth } = await teamCtx()
    const r = await ops(base, lAuth, [{ op: 'upsert', collection: 'tasks', id: 't1', data: { id: 't1', partId: leader.partId } }])
    expect(r.status).toBe(400)
  })

  it('ops 직행으로도 사번 중복은 막힌다', async () => {
    const { base, leader, lAuth } = await teamCtx()
    const r = await ops(base, lAuth, [{ op: 'upsert', collection: 'members', id: 'ghost', data: {
      id: 'ghost', partId: leader.partId, name: '유령', employeeNo: '200002', role: 'MEMBER',
    } }])
    expect(r.status).toBe(400)
  })

  it('/api/state는 내 파트 데이터만 내려준다', async () => {
    const { base, leader, lAuth } = await teamCtx()
    // 파트장이 다른 파트 행을 직접 만들어도 (parts는 리더 허용) 내 state에는 안 내려온다
    await ops(base, lAuth, [
      { op: 'upsert', collection: 'parts', id: 'p2', data: { id: 'p2', name: '다른파트', createdAt: 'x' } },
      { op: 'upsert', collection: 'tasks', id: 't2', data: {
        id: 't2', partId: 'p2', title: '남의 일', startDate: '2026-12-01', endDate: '2026-12-02',
        status: 'TODO', estimatedHours: 1, progress: 0, checklist: [],
      } },
    ])
    const s = await stateOf(base, lAuth)
    expect(s.tasks.find((t) => t.id === 't2')).toBeUndefined()
    expect(s.parts.find((p) => p.id === 'p2')).toBeUndefined()
  })
})

describe('세션·로그인 위생', () => {
  it('비인증 로스터에 사번이 없다', async () => {
    const { base } = await teamCtx()
    const roster = await (await api(base, '/api/members')).json()
    for (const m of roster.members) expect(m.employeeNo).toBeUndefined()
  })

  it('로그인 5회 실패 시 잠시 잠긴다 (429)', async () => {
    const { base, memberId } = await teamCtx()
    for (let i = 0; i < 5; i++) {
      const r = await api(base, '/api/auth/login', { method: 'POST', body: { memberId, password: 'wrong' } })
      expect(r.status).toBe(401)
    }
    const locked = await api(base, '/api/auth/login', { method: 'POST', body: { memberId, password: initialPw('200002') } })
    expect(locked.status).toBe(429)
  })

  it('본인 비밀번호를 바꾸면 다른 기기의 세션이 로그아웃된다', async () => {
    const { base, memberId, mAuth, memberToken } = await teamCtx()
    // 두 번째 기기 로그인
    const second = await (await api(base, '/api/auth/login', {
      method: 'POST', body: { memberId, password: initialPw('200002') },
    })).json()
    const sAuth = { authorization: `Bearer ${second.token}` }
    // 첫 기기에서 비밀번호 변경
    const r = await api(base, '/api/members/password', {
      method: 'POST', headers: mAuth, body: { memberId, password: 'new-pass-123' },
    })
    expect(r.status).toBe(200)
    expect((await api(base, '/api/state', { headers: sAuth })).status).toBe(401) // 다른 기기 차단
    expect((await api(base, '/api/state', { headers: { authorization: `Bearer ${memberToken}` } })).status).toBe(200) // 내 기기 유지
  })
})

describe('동기화 효율·충돌', () => {
  it('GET /api/version은 버전 숫자만 돌려준다', async () => {
    const { base, lAuth } = await teamCtx()
    const r = await (await api(base, '/api/version', { headers: lAuth })).json()
    expect(typeof r.version).toBe('number')
    expect(r.state).toBeUndefined()
  })

  it('낡은 baseUpdatedAt의 upsert는 건너뛰고 conflicts로 알려준다', async () => {
    const { base, leader, lAuth, mAuth } = await teamCtx()
    const task = {
      id: 't1', partId: leader.partId, title: 'v1', startDate: '2026-12-01', endDate: '2026-12-02',
      status: 'TODO', estimatedHours: 1, progress: 0, checklist: [], createdAt: 'a', updatedAt: 'a',
    }
    await ops(base, lAuth, [{ op: 'upsert', collection: 'tasks', id: 't1', data: task }])
    // 파트장이 v2로 갱신
    await ops(base, lAuth, [{ op: 'upsert', collection: 'tasks', id: 't1', data: { ...task, title: 'v2', updatedAt: 'b' } }])
    // 파트원이 v1 기준(updatedAt 'a')으로 덮어쓰기 시도
    const stale = await (await ops(base, mAuth, [{
      op: 'upsert', collection: 'tasks', id: 't1', baseUpdatedAt: 'a',
      data: { ...task, title: '늦은 수정', updatedAt: 'c' },
    }])).json()
    expect(stale.conflicts).toEqual([{ collection: 'tasks', id: 't1' }])
    const t = (await stateOf(base, lAuth)).tasks.find((x) => x.id === 't1')
    expect(t.title).toBe('v2') // 늦은 쪽이 이기지 않는다
  })
})

describe('백업 (2차 진단 P1-④)', () => {
  it('backupDb는 WAL 내용까지 포함한 전체 스냅샷을 만들고 오래된 세대를 정리한다', async () => {
    const { mkdtempSync, readdirSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { backupDb, openDb } = await import('./db.js')
    const dir = mkdtempSync(join(tmpdir(), 'aitm-bk-'))
    const { base } = ctx
    const { body } = await setup(base)
    const auth = { authorization: `Bearer ${body.token}` }
    await api(base, '/api/ops', { method: 'POST', headers: auth, body: { ops: [{ op: 'upsert', collection: 'tasks', id: 'bt', data: {
      id: 'bt', partId: body.partId, title: '백업 확인', startDate: '2026-12-07', endDate: '2026-12-11',
      status: 'TODO', estimatedHours: 1, progress: 0, checklist: [],
    } }] } })
    const f1 = backupDb(ctx.db, dir, 2)
    backupDb(ctx.db, dir, 2)
    backupDb(ctx.db, dir, 2)
    const files = readdirSync(dir).filter((f) => f.endsWith('.db'))
    expect(files).toHaveLength(2) // keep=2 세대만 남는다
    // 스냅샷을 열어 데이터가 온전한지 확인
    const snap = openDb(f1.endsWith(files[0]) || f1.endsWith(files[1]) ? f1 : join(dir, files[0]))
    const row = snap.prepare("SELECT data FROM entities WHERE collection='tasks' AND id='bt'").get()
    expect(row).toBeTruthy()
  })
})

describe('마이그레이션 v2 — workLog 잔존 필드 정리', () => {
  it('v1 상태의 DB에서 tasks의 workLog를 제거하며 버전이 2가 된다', () => {
    const { db } = ctx
    // v1 상태 재현: 버전을 1로 되돌리고 workLog가 남은 옛 문서를 넣는다
    db.prepare("UPDATE meta SET value = '1' WHERE key = 'dbSchemaVersion'").run()
    db.prepare('INSERT INTO entities (collection, id, data, updated_at) VALUES (?, ?, ?, ?)')
      .run('tasks', 'old1', JSON.stringify({ id: 'old1', title: '옛 문서', workLog: { '2026-12-09': 2 } }), 'x')
    runMigrations(db)
    expect(dbSchemaVersion(db)).toBe(CURRENT_DB_VERSION)
    expect(CURRENT_DB_VERSION).toBeGreaterThanOrEqual(2)
    const doc = JSON.parse(db.prepare("SELECT data FROM entities WHERE id='old1'").get().data)
    expect(doc.workLog).toBeUndefined()
    expect(doc.title).toBe('옛 문서') // 나머지 필드는 보존
  })
})

describe('마이그레이션 v3 — 필요사항을 상세내용으로 병합', () => {
  it('tasks·templates의 prerequisites가 description 앞에 합쳐지고 필드는 사라진다', () => {
    const { db } = ctx
    db.prepare("UPDATE meta SET value = '2' WHERE key = 'dbSchemaVersion'").run()
    const ins = db.prepare('INSERT INTO entities (collection, id, data, updated_at) VALUES (?, ?, ?, ?)')
    ins.run('tasks', 'p1t', JSON.stringify({ id: 'p1t', title: 't', prerequisites: 'DW 권한', description: '본문' }), 'x')
    ins.run('tasks', 'p2t', JSON.stringify({ id: 'p2t', title: 't2', prerequisites: '권한만' }), 'x')
    ins.run('tasks', 'p3t', JSON.stringify({ id: 'p3t', title: 't3', description: '그대로' }), 'x')
    ins.run('templates', 'tp1', JSON.stringify({
      id: 'tp1', title: 'tpl', prerequisites: '템플릿 필요',
      children: [{ title: 'c', prerequisites: '하위 필요', estimatedHours: 1, checklist: [] }],
    }), 'x')
    runMigrations(db)
    expect(dbSchemaVersion(db)).toBeGreaterThanOrEqual(3)
    const read = (c, id) => JSON.parse(db.prepare('SELECT data FROM entities WHERE collection=? AND id=?').get(c, id).data)
    const t1 = read('tasks', 'p1t')
    expect(t1.description).toBe('## 필요 사항\n\nDW 권한\n\n본문')
    expect(t1.prerequisites).toBeUndefined()
    expect(read('tasks', 'p2t').description).toBe('## 필요 사항\n\n권한만')
    expect(read('tasks', 'p3t').description).toBe('그대로')
    const tp = read('templates', 'tp1')
    expect(tp.description).toContain('템플릿 필요')
    expect(tp.children[0].description).toContain('하위 필요')
    expect(tp.children[0].prerequisites).toBeUndefined()
  })
})

// ── 실시간 공동 편집: 동시 편집 병합 + SSE 알림

async function setupWithTask(base) {
  const s = await setup(base)
  const { token, partId } = s.body
  const auth = { authorization: `Bearer ${token}` }
  const task = {
    id: 'T1', partId, parentTaskId: undefined, cycleType: 'SINGLE', title: '데이터 추출',
    startDate: '2026-12-14', endDate: '2026-12-16', status: 'TODO', estimatedHours: 3, progress: 0,
    checklist: [{ id: 'c1', text: '권한 신청', done: false }, { id: 'c2', text: '쿼리 작성', done: false }],
    description: '줄1\n줄2\n줄3', createdAt: 'T0', updatedAt: 'T0',
  }
  await api(base, '/api/ops', {
    method: 'POST', headers: auth,
    body: { ops: [{ op: 'upsert', collection: 'tasks', id: 'T1', data: task }] },
  })
  const push = (doc, extra = {}) => api(base, '/api/ops', {
    method: 'POST', headers: auth,
    body: { ops: [{ op: 'upsert', collection: 'tasks', id: 'T1', data: doc, baseUpdatedAt: 'T0', base: task, ...extra }] },
  })
  return { token, partId, auth, task, push }
}

describe('동시 편집 병합 — 같은 TASK를 두 사람이 고쳐도 덮지 않는다', () => {
  it('상세 내용의 서로 다른 줄 수정이 모두 남고 conflict가 아니다', async () => {
    const { base } = ctx
    const { task, push } = await setupWithTask(base)
    await push({ ...task, description: '줄1 고침\n줄2\n줄3', updatedAt: 'TA' })
    const r = await push({ ...task, description: '줄1\n줄2\n줄3 고침', updatedAt: 'TB' })
    const body = await r.json()
    expect(body.conflicts ?? []).toEqual([])
    const saved = body.state.tasks.find((t) => t.id === 'T1')
    expect(saved.description).toBe('줄1 고침\n줄2\n줄3 고침')
  })

  it('서로 다른 체크 항목을 동시에 체크하면 둘 다 체크된다', async () => {
    const { base } = ctx
    const { task, push } = await setupWithTask(base)
    await push({ ...task, checklist: [{ id: 'c1', text: '권한 신청', done: true }, task.checklist[1]], updatedAt: 'TA' })
    const r = await push({ ...task, checklist: [task.checklist[0], { id: 'c2', text: '쿼리 작성', done: true }], updatedAt: 'TB' })
    const body = await r.json()
    expect(body.conflicts ?? []).toEqual([])
    const saved = body.state.tasks.find((t) => t.id === 'T1')
    expect(saved.checklist).toEqual([
      { id: 'c1', text: '권한 신청', done: true },
      { id: 'c2', text: '쿼리 작성', done: true },
    ])
  })

  it('한쪽의 진행률 변경과 다른 쪽의 상세 수정이 둘 다 남는다', async () => {
    const { base } = ctx
    const { task, push } = await setupWithTask(base)
    await push({ ...task, progress: 60, status: 'IN_PROGRESS', updatedAt: 'TA' })
    const r = await push({ ...task, description: '줄1\n줄2\n줄3\n추가 메모', updatedAt: 'TB' })
    const saved = (await r.json()).state.tasks.find((t) => t.id === 'T1')
    expect(saved.progress).toBe(60)
    expect(saved.status).toBe('IN_PROGRESS')
    expect(saved.description).toBe('줄1\n줄2\n줄3\n추가 메모')
  })

  it('base가 없으면 기존처럼 conflict로 알리고 덮지 않는다', async () => {
    const { base } = ctx
    const { task, push } = await setupWithTask(base)
    await push({ ...task, description: 'A', updatedAt: 'TA' })
    const r = await push({ ...task, description: 'B', updatedAt: 'TB' }, { base: undefined })
    const body = await r.json()
    expect(body.conflicts).toEqual([{ collection: 'tasks', id: 'T1' }])
    expect(body.state.tasks.find((t) => t.id === 'T1').description).toBe('A')
  })
})

describe('실시간 알림 (SSE)', () => {
  it('변경이 적용되면 접속한 스트림으로 새 버전이 밀려온다', async () => {
    const { base } = ctx
    const { token, auth, task } = await setupWithTask(base)
    const res = await fetch(`${base}/api/events?token=${token}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    const reader = res.body.getReader()
    const td = new TextDecoder()
    let buf = ''
    const readEvent = async () => {
      while (!buf.includes('\n\n')) {
        const { value, done } = await reader.read()
        if (done) throw new Error('stream closed')
        buf += td.decode(value)
      }
      const idx = buf.indexOf('\n\n')
      const ev = buf.slice(0, idx)
      buf = buf.slice(idx + 2)
      return ev
    }
    const first = await readEvent() // 접속 직후 현재 버전을 알려준다
    expect(first).toMatch(/version/)
    const before = JSON.parse(first.replace(/^data: /, '')).version
    await api(base, '/api/ops', {
      method: 'POST', headers: auth,
      body: { ops: [{ op: 'upsert', collection: 'tasks', id: 'T1', data: { ...task, progress: 10, updatedAt: 'TX' } }] },
    })
    const second = await readEvent()
    expect(JSON.parse(second.replace(/^data: /, '')).version).toBeGreaterThan(before)
    await reader.cancel()
  })

  it('토큰 없이 이벤트 스트림은 거부된다', async () => {
    const res = await fetch(`${ctx.base}/api/events`)
    expect(res.status).toBe(401)
  })

  it('쿼리 토큰은 이벤트 스트림에서만 통한다 (다른 API는 헤더 필수)', async () => {
    const { base } = ctx
    const { token } = await setupWithTask(base)
    const res = await fetch(`${base}/api/state?token=${token}`)
    expect(res.status).toBe(401)
  })
})

describe('수동 백업 API — 설정의 [지금 서버 백업]', () => {
  it('파트장이 백업하면 manual- 파일이 생기고 목록에 종류와 함께 보인다', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'hap-backup-'))
    const { server } = createApp({ dbFile: ':memory:', backupDir: dir })
    await new Promise((r) => server.listen(0, r))
    const base = `http://127.0.0.1:${server.address().port}`
    try {
      const s = await api(base, '/api/setup', {
        method: 'POST', body: { partName: '데이터파트', leaderName: '김파트장', employeeNo: '100001' },
      })
      const auth = { authorization: `Bearer ${(await s.json()).token}` }
      const r = await api(base, '/api/backup', { method: 'POST', headers: auth })
      expect(r.status).toBe(200)
      const { file } = await r.json()
      expect(file).toMatch(/^manual-.*\.db$/)
      const list = await (await api(base, '/api/backups', { headers: auth })).json()
      expect(list.backups[0]).toMatchObject({ name: file, kind: '수동' })
      expect(list.backups[0].size).toBeGreaterThan(0)
    } finally {
      await new Promise((r) => server.close(r))
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('파트원은 백업을 만들 수 없다 (403)', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'hap-backup-'))
    const { server } = createApp({ dbFile: ':memory:', backupDir: dir })
    await new Promise((r) => server.listen(0, r))
    const base = `http://127.0.0.1:${server.address().port}`
    try {
      const s = await (await api(base, '/api/setup', {
        method: 'POST', body: { partName: '데이터파트', leaderName: '김파트장', employeeNo: '100001' },
      })).json()
      const leaderAuth = { authorization: `Bearer ${s.token}` }
      const added = await (await api(base, '/api/members', {
        method: 'POST', headers: leaderAuth, body: { name: '박대리', employeeNo: '100002', role: 'MEMBER' },
      })).json()
      const login = await (await api(base, '/api/auth/login', {
        method: 'POST', body: { memberId: added.memberId, password: added.initialPassword },
      })).json()
      const r = await api(base, '/api/backup', {
        method: 'POST', headers: { authorization: `Bearer ${login.token}` },
      })
      expect(r.status).toBe(403)
    } finally {
      await new Promise((r) => server.close(r))
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('백업 폴더가 설정되지 않은 서버는 400', async () => {
    const { base } = ctx
    const { body } = await setup(base)
    const r = await api(base, '/api/backup', {
      method: 'POST', headers: { authorization: `Bearer ${body.token}` },
    })
    expect(r.status).toBe(400)
  })
})
