// REST API + 정적 파일 서빙 — 외부 의존성 없이 Node 내장 http만 사용
import { createServer } from 'node:http'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { basename, extname, join, normalize } from 'node:path'
import {
  applyOps, backupDb, checkLogin, createSession, dropOtherSessions, dropSession, dropSessionsOf,
  employeeNoTaken, getEntity, hasPassword, isEmpty, memberIdForToken, mustChangePassword,
  newId, openDb, purgeExpiredSessions, readState, setPassword, stateVersion,
} from './db.js'

const EMPLOYEE_NO = /^\d{6}$/
const initialPasswordFor = (employeeNo) => `${employeeNo}1234!`
const MIN_PASSWORD = 8

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.map': 'application/json',
}

const json = (res, status, body) => {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(text)
}

// 로그인 시도 제한 — 계정당 연속 5회 실패 시 60초 잠금 (초기 비밀번호 추측 방어)
const LOGIN_MAX_FAILS = 5
const LOGIN_LOCK_MS = 60_000

async function readBody(req, limitBytes = 8 * 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    if (size > limitBytes) throw new Error('요청 본문이 너무 큽니다.')
    chunks.push(c)
  }
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

const bearer = (req) => {
  const h = req.headers.authorization ?? ''
  return h.startsWith('Bearer ') ? h.slice(7) : null
}

export function createApp({ dbFile = ':memory:', staticDir = null, backupDir = null, backupKeep = 14 } = {}) {
  const db = openDb(dbFile)
  purgeExpiredSessions(db)
  const loginGuard = new Map() // memberId → { fails, lockedUntil }

  // 실시간 알림 (SSE) — 변경이 적용되면 접속한 브라우저에 새 버전을 밀어 넣어
  // 폴링 주기를 기다리지 않고 바로 당겨 받게 한다 (공동 편집의 체감 속도)
  const sseClients = new Set()
  const broadcast = (version) => {
    for (const res of sseClients) res.write(`data: ${JSON.stringify({ version })}\n\n`)
  }
  const heartbeat = setInterval(() => {
    for (const res of sseClients) res.write(': ping\n\n')
  }, 25_000)
  heartbeat.unref?.()
  const actorOf = (memberId) => {
    const m = getEntity(db, 'members', memberId)
    return m ? { id: m.id, partId: m.partId, role: m.role, name: m.name } : null
  }

  const handlers = {
    'GET /api/health': async (_req, res) => json(res, 200, { ok: true, empty: isEmpty(db) }),

    // 최초 1회: 파트와 파트장을 만든다 (구성원이 하나도 없을 때만 허용)
    'POST /api/setup': async (req, res) => {
      if (!isEmpty(db)) return json(res, 409, { error: '이미 초기화된 서버입니다.' })
      const { partName, leaderName, employeeNo } = await readBody(req)
      if (!partName?.trim() || !leaderName?.trim()) return json(res, 400, { error: '파트 이름과 파트장 이름이 필요합니다.' })
      const no = String(employeeNo ?? '').trim()
      if (!EMPLOYEE_NO.test(no)) return json(res, 400, { error: '사번은 숫자 6자리입니다.' })
      const partId = newId()
      const memberId = newId()
      const now = new Date().toISOString()
      applyOps(db, [
        { op: 'upsert', collection: 'parts', id: partId, data: { id: partId, name: partName.trim(), createdAt: now } },
        { op: 'upsert', collection: 'members', id: memberId, data: { id: memberId, partId, name: leaderName.trim(), employeeNo: no, role: 'LEADER' } },
      ])
      // 초기 비밀번호는 사번1234! — 첫 로그인에서 반드시 바꾼다
      setPassword(db, memberId, initialPasswordFor(no), { mustChange: true })
      const session = createSession(db, memberId)
      return json(res, 200, {
        token: session.token, memberId, partId,
        mustChangePassword: true, initialPassword: initialPasswordFor(no),
      })
    },

    // 로그인 가능한 구성원 목록 — 이름·역할만. 사번은 비인증 응답에 싣지 않는다
    'GET /api/members': async (_req, res) => {
      const state = readState(db)
      return json(res, 200, {
        members: state.members.map((m) => ({
          id: m.id, partId: m.partId, name: m.name, role: m.role, hasPassword: m.hasPassword,
        })),
        parts: state.parts.map((p) => ({ id: p.id, name: p.name })),
      })
    },

    'POST /api/auth/login': async (req, res) => {
      purgeExpiredSessions(db)
      const { memberId, password } = await readBody(req)
      if (!memberId) return json(res, 400, { error: '구성원을 선택하세요.' })
      const guard = loginGuard.get(memberId)
      if (guard?.lockedUntil && guard.lockedUntil > Date.now()) {
        return json(res, 429, { error: '로그인 시도가 많아 잠시 잠겼습니다. 1분 후 다시 시도하세요.' })
      }
      if (!hasPassword(db, memberId)) {
        return json(res, 403, { error: '비밀번호가 설정되지 않은 계정입니다. 파트장에게 초기 비밀번호를 요청하세요.' })
      }
      if (!checkLogin(db, memberId, password)) {
        const fails = (guard?.fails ?? 0) + 1
        loginGuard.set(memberId, {
          fails, lockedUntil: fails >= LOGIN_MAX_FAILS ? Date.now() + LOGIN_LOCK_MS : 0,
        })
        return json(res, 401, { error: '비밀번호가 일치하지 않습니다.' })
      }
      loginGuard.delete(memberId)
      const session = createSession(db, memberId)
      return json(res, 200, { token: session.token, memberId, mustChangePassword: mustChangePassword(db, memberId) })
    },

    'POST /api/auth/logout': async (req, res) => {
      const token = bearer(req)
      if (token) dropSession(db, token)
      return json(res, 200, { ok: true })
    },
  }

  // 인증이 필요한 경로
  const authed = {
    'GET /api/auth/me': async (_req, res, memberId) => json(res, 200, { memberId }),

    'GET /api/state': async (_req, res, memberId) =>
      json(res, 200, {
        version: stateVersion(db), memberId,
        mustChangePassword: mustChangePassword(db, memberId),
        state: readState(db, actorOf(memberId)?.partId ?? null),
      }),

    // 변경 유무만 확인하는 경량 폴링용 — 전체 상태 전송 없이 버전만
    'GET /api/version': async (_req, res) => json(res, 200, { version: stateVersion(db) }),

    // 수동 백업 — 설정의 [지금 서버 백업]. 파일은 manual- 라벨로 남는다
    'POST /api/backup': async (_req, res, memberId) => {
      if (actorOf(memberId)?.role !== 'LEADER') return json(res, 403, { error: '파트장만 백업할 수 있습니다.' })
      if (!backupDir) return json(res, 400, { error: '백업 폴더가 설정되지 않은 서버입니다.' })
      const file = backupDb(db, backupDir, backupKeep, 'manual')
      return json(res, 200, { file: basename(file) })
    },

    // 백업 목록 — 어떤 파일이 무엇인지 라벨로 알 수 있게
    'GET /api/backups': async (_req, res, memberId) => {
      if (actorOf(memberId)?.role !== 'LEADER') return json(res, 403, { error: '파트장만 볼 수 있습니다.' })
      if (!backupDir || !existsSync(backupDir)) return json(res, 200, { backups: [] })
      const KIND = { manual: '수동', startup: '기동 전', daily: '자동(24h)' }
      const backups = readdirSync(backupDir)
        .filter((f) => f.endsWith('.db'))
        .map((f) => {
          const st = statSync(join(backupDir, f))
          return { name: f, kind: KIND[f.split('-')[0]] ?? '이전', size: st.size, mtime: st.mtimeMs }
        })
        .sort((a, b) => b.mtime - a.mtime)
      return json(res, 200, { backups })
    },

    // 실시간 알림 스트림 — 연결 직후 현재 버전을 알려주고, 변경 때마다 새 버전을 밀어 준다
    'GET /api/events': async (req, res) => {
      res.writeHead(200, {
        'content-type': 'text/event-stream', 'cache-control': 'no-store',
        connection: 'keep-alive', 'x-accel-buffering': 'no',
      })
      res.write(`data: ${JSON.stringify({ version: stateVersion(db) })}\n\n`)
      sseClients.add(res)
      req.on('close', () => sseClients.delete(res))
    },

    // 변경분만 보낸다 — 서로 다른 항목을 고친 두 사람의 작업이 모두 남는다
    'POST /api/ops': async (req, res, memberId) => {
      const { ops } = await readBody(req)
      if (!Array.isArray(ops)) return json(res, 400, { error: 'ops 배열이 필요합니다.' })
      const actor = actorOf(memberId)
      if (!actor) return json(res, 403, { error: '구성원 정보를 찾을 수 없습니다.' })
      if (ops.length === 0) {
        return json(res, 200, { version: stateVersion(db), state: readState(db, actor.partId) })
      }
      try {
        const { version, conflicts } = applyOps(db, ops, actor)
        broadcast(version)
        return json(res, 200, { version, conflicts, state: readState(db, actor.partId) })
      } catch (e) {
        return json(res, e?.status === 403 ? 403 : 400, { error: String(e.message ?? e) })
      }
    },

    // 구성원 추가 — 파트장만. 초기 비밀번호를 사번1234!로 자동 설정한다
    'POST /api/members': async (req, res, actorId) => {
      const { name, role, employeeNo } = await readBody(req)
      const state = readState(db)
      const actor = state.members.find((m) => m.id === actorId)
      if (actor?.role !== 'LEADER') return json(res, 403, { error: '파트장만 구성원을 추가할 수 있습니다.' })
      if (!name?.trim()) return json(res, 400, { error: '이름을 입력하세요.' })
      const no = String(employeeNo ?? '').trim()
      if (!EMPLOYEE_NO.test(no)) return json(res, 400, { error: '사번은 숫자 6자리입니다.' })
      if (employeeNoTaken(db, no)) return json(res, 409, { error: `이미 등록된 사번입니다: ${no}` })
      const memberId = newId()
      applyOps(db, [{
        op: 'upsert', collection: 'members', id: memberId,
        data: { id: memberId, partId: actor.partId, name: name.trim(), employeeNo: no, role: role === 'LEADER' ? 'LEADER' : 'MEMBER' },
      }])
      setPassword(db, memberId, initialPasswordFor(no), { mustChange: true })
      broadcast(stateVersion(db))
      return json(res, 200, { memberId, initialPassword: initialPasswordFor(no) })
    },

    // 사번 변경 — 파트장만. 초기 비밀번호 상태면 새 사번 기준으로 다시 발급한다
    'POST /api/members/employee-no': async (req, res, actorId) => {
      const { memberId, employeeNo } = await readBody(req)
      const state = readState(db)
      const actor = state.members.find((m) => m.id === actorId)
      const target = state.members.find((m) => m.id === memberId)
      if (!target) return json(res, 404, { error: '구성원을 찾을 수 없습니다.' })
      if (actor?.role !== 'LEADER' || actor.partId !== target.partId) {
        return json(res, 403, { error: '파트장만 사번을 변경할 수 있습니다.' })
      }
      const no = String(employeeNo ?? '').trim()
      if (!EMPLOYEE_NO.test(no)) return json(res, 400, { error: '사번은 숫자 6자리입니다.' })
      if (employeeNoTaken(db, no, memberId)) return json(res, 409, { error: `이미 등록된 사번입니다: ${no}` })
      applyOps(db, [{ op: 'upsert', collection: 'members', id: memberId, data: { ...target, employeeNo: no } }])
      if (mustChangePassword(db, memberId) || !hasPassword(db, memberId)) {
        setPassword(db, memberId, initialPasswordFor(no), { mustChange: true })
      }
      broadcast(stateVersion(db))
      return json(res, 200, { ok: true, initialPassword: initialPasswordFor(no) })
    },

    // 비밀번호 설정/해제: 본인 또는 파트장
    'POST /api/members/password': async (req, res, actorId) => {
      const { memberId, password } = await readBody(req)
      const state = readState(db)
      const actor = state.members.find((m) => m.id === actorId)
      const target = state.members.find((m) => m.id === memberId)
      if (!target) return json(res, 404, { error: '구성원을 찾을 수 없습니다.' })
      const isSelf = actorId === memberId
      const isLeaderOfPart = actor?.role === 'LEADER' && actor.partId === target.partId
      if (!isSelf && !isLeaderOfPart) return json(res, 403, { error: '본인 또는 파트장만 변경할 수 있습니다.' })

      if (!isSelf) {
        // 파트장의 초기화 — 사번 기준 초기 비밀번호로 되돌리고 다시 강제 변경 상태로 둔다
        if (!EMPLOYEE_NO.test(String(target.employeeNo ?? ''))) {
          return json(res, 400, { error: '사번이 없는 계정입니다. 사번을 먼저 등록하세요.' })
        }
        const initial = initialPasswordFor(target.employeeNo)
        setPassword(db, memberId, initial, { mustChange: true })
        dropSessionsOf(db, memberId)
        return json(res, 200, { ok: true, initialPassword: initial })
      }

      // 본인 변경 — 규칙 검사 후 강제 변경 상태 해제
      if (!password || password.length < MIN_PASSWORD) {
        return json(res, 400, { error: `비밀번호는 ${MIN_PASSWORD}자 이상이어야 합니다.` })
      }
      if (target.employeeNo && password === initialPasswordFor(target.employeeNo)) {
        return json(res, 400, { error: '초기 비밀번호와 다른 비밀번호로 바꿔주세요.' })
      }
      setPassword(db, memberId, password, { mustChange: false })
      dropOtherSessions(db, memberId, bearer(req)) // 지금 기기만 남기고 다른 기기 세션 해제
      return json(res, 200, { ok: true })
    },
  }

  const serveStatic = async (req, res) => {
    if (!staticDir) return json(res, 404, { error: 'not found' })
    const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0])
    const rel = normalize(urlPath).replace(/^(\.\.[/\\])+/, '')
    let file = join(staticDir, rel)
    try {
      const s = await stat(file)
      if (s.isDirectory()) file = join(file, 'index.html')
    } catch {
      file = join(staticDir, 'index.html') // SPA 폴백
    }
    try {
      const body = await readFile(file)
      const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'
      const cache = file.includes(`${'/assets/'}`) ? 'public, max-age=31536000, immutable' : 'no-cache'
      const headers = { 'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff' }
      if (type.startsWith('text/html')) headers['x-frame-options'] = 'DENY'
      res.writeHead(200, headers)
      res.end(body)
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('not found')
    }
  }

  const server = createServer(async (req, res) => {
    const method = req.method ?? 'GET'
    const path = (req.url ?? '/').split('?')[0]
    const key = `${method} ${path}`
    try {
      if (handlers[key]) return await handlers[key](req, res)
      if (authed[key]) {
        // EventSource는 헤더를 못 붙인다 — 이벤트 스트림만 쿼리 토큰을 허용한다
        let token = bearer(req)
        if (!token && path === '/api/events') {
          token = new URLSearchParams((req.url ?? '').split('?')[1] ?? '').get('token')
        }
        const memberId = memberIdForToken(db, token)
        if (!memberId) return json(res, 401, { error: '로그인이 필요합니다.' })
        return await authed[key](req, res, memberId)
      }
      if (path.startsWith('/api/')) return json(res, 404, { error: 'not found' })
      return await serveStatic(req, res)
    } catch (e) {
      return json(res, 500, { error: String(e?.message ?? e) })
    }
  })

  // 종료 시 열린 이벤트 스트림을 먼저 닫는다 — close()가 연결 종료를 기다리며 멈추지 않게
  const originalClose = server.close.bind(server)
  server.close = (cb) => {
    clearInterval(heartbeat)
    for (const res of sseClients) res.end()
    sseClients.clear()
    return originalClose(cb)
  }

  return { server, db }
}
