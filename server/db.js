// SQLite 스키마와 질의 — Node 24 내장 node:sqlite (네이티브 빌드 없음)
import { DatabaseSync } from 'node:sqlite'
import { randomUUID, scryptSync, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { mergeTask } from './merge.js'

/** 공유 컬렉션: 클라이언트 AppData의 배열 필드와 1:1 */
export const COLLECTIONS = ['parts', 'members', 'tasks', 'templates', 'capacityOverrides', 'settings', 'feedback']

/** settings는 partId가 식별자 — 컬렉션별 기본키 필드 */
export const ID_FIELD = { settings: 'partId' }
export const idOf = (collection, row) => row[ID_FIELD[collection] ?? 'id']

const SCHEMA = `
CREATE TABLE IF NOT EXISTS entities (
  collection TEXT NOT NULL,
  id         TEXT NOT NULL,
  data       TEXT NOT NULL,          -- JSON 본문
  updated_at TEXT NOT NULL,
  PRIMARY KEY (collection, id)
);
CREATE TABLE IF NOT EXISTS credentials (
  member_id   TEXT PRIMARY KEY,
  salt        TEXT NOT NULL,
  hash        TEXT NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 0,  -- 1이면 첫 로그인에서 반드시 변경
  updated_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  member_id  TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_member ON sessions(member_id);
`

const SESSION_DAYS = 30

/**
 * 버전 기반 스키마 마이그레이션 — 기존 데이터에 영향을 주는 스키마 변경은
 * 반드시 여기에 보존 변환 단계(up)를 추가한다. 절차는 docs/db-migrations.md 참고.
 * 각 단계는 트랜잭션으로 적용되며 실패 시 롤백된다.
 */
export const DB_MIGRATIONS = [
  // 기본 스키마는 CREATE IF NOT EXISTS로 보장되므로 v1은 버전 기록만 한다
  { version: 1, name: 'baseline', up: () => {} },
  // v2: 철회된 일자별 기록(workLog) 잔존 필드를 tasks 문서에서 제거한다 — 나머지 필드는 보존
  {
    version: 2,
    name: 'strip-worklog',
    up: (db) => {
      const rows = db.prepare("SELECT id, data FROM entities WHERE collection = 'tasks'").all()
      const update = db.prepare("UPDATE entities SET data = ? WHERE collection = 'tasks' AND id = ?")
      for (const r of rows) {
        const doc = JSON.parse(r.data)
        if ('workLog' in doc) {
          delete doc.workLog
          update.run(JSON.stringify(doc), r.id)
        }
      }
    },
  },
  // v3: '필요 사항' 필드 폐지 — 기존 내용을 잃지 않도록 상세내용(description) 앞에 섹션으로 병합한다
  {
    version: 3,
    name: 'merge-prerequisites-into-description',
    up: (db) => {
      const merge = (doc) => {
        const pre = typeof doc.prerequisites === 'string' ? doc.prerequisites.trim() : ''
        if ('prerequisites' in doc) delete doc.prerequisites
        if (!pre) return
        const head = `## 필요 사항\n\n${pre}`
        doc.description = doc.description?.trim() ? `${head}\n\n${doc.description}` : head
      }
      for (const collection of ['tasks', 'templates']) {
        const rows = db.prepare('SELECT id, data FROM entities WHERE collection = ?').all(collection)
        const update = db.prepare('UPDATE entities SET data = ? WHERE collection = ? AND id = ?')
        for (const r of rows) {
          const doc = JSON.parse(r.data)
          const before = JSON.stringify(doc)
          merge(doc)
          if (Array.isArray(doc.children)) doc.children.forEach(merge)
          const after = JSON.stringify(doc)
          if (after !== before) update.run(after, collection, r.id)
        }
      }
    },
  },
]
export const CURRENT_DB_VERSION = DB_MIGRATIONS[DB_MIGRATIONS.length - 1].version

export function dbSchemaVersion(db) {
  const row = db.prepare("SELECT value FROM meta WHERE key = 'dbSchemaVersion'").get()
  return row ? Number(row.value) : 0
}

export function runMigrations(db) {
  for (const m of DB_MIGRATIONS) {
    if (m.version <= dbSchemaVersion(db)) continue
    db.exec('BEGIN')
    try {
      m.up(db)
      db.prepare(`INSERT INTO meta (key, value) VALUES ('dbSchemaVersion', ?)
                  ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(String(m.version))
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
}

export function openDb(file) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(SCHEMA)
  runMigrations(db)
  return db
}

/**
 * 전체 스냅샷 백업 — VACUUM INTO는 WAL에만 있는 커밋까지 포함한 일관된 사본을 만든다.
 * keep 세대만 남기고 오래된 백업을 정리한다. 반환: 백업 파일 경로.
 */
export function backupDb(db, dir, keep = 14, label = 'app') {
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  let file = join(dir, `${label}-${stamp}.db`)
  let n = 1
  while (existsSync(file)) file = join(dir, `${label}-${stamp}-${++n}.db`)
  db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`)
  // 같은 라벨끼리만 세대 정리 — 수동 백업이 자동 백업에 밀려 지워지지 않게
  const old = readdirSync(dir).filter((f) => f.startsWith(`${label}-`) && f.endsWith('.db')).sort()
  for (const f of old.slice(0, Math.max(0, old.length - keep))) rmSync(join(dir, f))
  return file
}

const nowISO = () => new Date().toISOString()

// ── 비밀번호 (scrypt + 사용자별 솔트)
export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  return { salt, hash: scryptSync(password, salt, 64).toString('hex') }
}
export function verifyPassword(password, salt, expected) {
  const actual = scryptSync(password, salt, 64)
  const want = Buffer.from(expected, 'hex')
  return actual.length === want.length && timingSafeEqual(actual, want)
}

export function setPassword(db, memberId, password, { mustChange = false } = {}) {
  if (password === null) {
    db.prepare('DELETE FROM credentials WHERE member_id = ?').run(memberId)
    return
  }
  const { salt, hash } = hashPassword(password)
  db.prepare(`INSERT INTO credentials (member_id, salt, hash, must_change, updated_at) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(member_id) DO UPDATE SET salt = excluded.salt, hash = excluded.hash,
                must_change = excluded.must_change, updated_at = excluded.updated_at`)
    .run(memberId, salt, hash, mustChange ? 1 : 0, nowISO())
}

/** 초기 비밀번호 상태인가 — 첫 로그인 강제 변경 판단 */
export function mustChangePassword(db, memberId) {
  const row = db.prepare('SELECT must_change FROM credentials WHERE member_id = ?').get(memberId)
  return Boolean(row && Number(row.must_change) === 1)
}

/** 사번 중복 검사 (본인 제외) */
export function employeeNoTaken(db, employeeNo, exceptMemberId) {
  const rows = db.prepare("SELECT id, data FROM entities WHERE collection = 'members'").all()
  return rows.some((r) => {
    if (r.id === exceptMemberId) return false
    try { return JSON.parse(r.data).employeeNo === employeeNo } catch { return false }
  })
}

export function hasPassword(db, memberId) {
  return Boolean(db.prepare('SELECT 1 FROM credentials WHERE member_id = ?').get(memberId))
}

export function checkLogin(db, memberId, password) {
  const row = db.prepare('SELECT salt, hash FROM credentials WHERE member_id = ?').get(memberId)
  if (!row) return false
  return verifyPassword(password ?? '', row.salt, row.hash)
}

// ── 세션
/** 본인 비밀번호 변경 시: 지금 쓰는 토큰만 남기고 다른 기기 세션을 모두 끊는다 */
export function dropOtherSessions(db, memberId, keepToken) {
  db.prepare('DELETE FROM sessions WHERE member_id = ? AND token != ?').run(memberId, keepToken ?? '')
}
/** 만료된 세션 행 정리 — 기동·로그인 시점에 호출한다 */
export function purgeExpiredSessions(db) {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString())
}

export function createSession(db, memberId) {
  const token = randomBytes(32).toString('hex')
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString()
  db.prepare('INSERT INTO sessions (token, member_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, memberId, nowISO(), expires)
  return { token, expiresAt: expires }
}
export function memberIdForToken(db, token) {
  if (!token) return null
  const row = db.prepare('SELECT member_id, expires_at FROM sessions WHERE token = ?').get(token)
  if (!row) return null
  if (row.expires_at < nowISO()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
    return null
  }
  return row.member_id
}
export function dropSession(db, token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
}
export function dropSessionsOf(db, memberId) {
  db.prepare('DELETE FROM sessions WHERE member_id = ?').run(memberId)
}

// ── 공유 상태
/** 한 행을 JSON으로 — 인가·병합 검사용 */
export function getEntity(db, collection, id) {
  const row = db.prepare('SELECT data FROM entities WHERE collection = ? AND id = ?').get(collection, id)
  if (!row) return null
  try { return JSON.parse(row.data) } catch { return null }
}

/** partId를 주면 그 파트의 데이터만 내려준다 (멀티 파트 격리) */
export function readState(db, partId = null) {
  const state = {}
  for (const c of COLLECTIONS) state[c] = []
  const rows = db.prepare('SELECT collection, data FROM entities').all()
  for (const r of rows) {
    if (!state[r.collection]) continue
    const doc = JSON.parse(r.data)
    if (partId !== null) {
      const owner = r.collection === 'parts' ? doc.id : doc.partId
      if (owner !== undefined && owner !== partId) continue
    }
    state[r.collection].push(doc)
  }
  // 구성원에는 비밀번호 설정 여부만 노출한다 (해시는 서버 밖으로 나가지 않는다)
  const creds = db.prepare('SELECT member_id, must_change FROM credentials').all()
  const withPw = new Set(creds.map((r) => r.member_id))
  const mustChange = new Set(creds.filter((r) => Number(r.must_change) === 1).map((r) => r.member_id))
  state.members = state.members.map((m) => ({
    ...m,
    passwordHash: undefined,
    hasPassword: withPw.has(m.id),
    mustChangePassword: mustChange.has(m.id),
  }))
  return state
}

export function stateVersion(db) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get('version')
  return row ? Number(row.value) : 0
}
function bumpVersion(db) {
  const next = stateVersion(db) + 1
  db.prepare(`INSERT INTO meta (key, value) VALUES ('version', ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(String(next))
  return next
}

// ── 쓰기 규칙 (2차 진단 반영)
const forbid = (msg) => { const e = new Error(msg); e.status = 403; return e }

/** 파트장만 쓸 수 있는 컬렉션 — 구성원·설정·파트는 운영의 뼈대다 */
const LEADER_ONLY = ['members', 'settings', 'parts']

/** 컬렉션별 최소 스키마 — 부분 쓰기로 문서가 소실되거나 깨진 행이 저장되는 것을 막는다 */
const SCHEMAS = {
  parts: { id: 'string', name: 'string' },
  members: { id: 'string', partId: 'string', name: 'string', role: 'string' },
  tasks: {
    id: 'string', partId: 'string', title: 'string', startDate: 'string', endDate: 'string',
    status: 'string', estimatedHours: 'number', progress: 'number', checklist: 'array',
  },
  templates: {
    id: 'string', partId: 'string', title: 'string', cycleType: 'string',
    estimatedHours: 'number', children: 'array', history: 'array', version: 'number',
  },
  capacityOverrides: { id: 'string', partId: 'string', memberId: 'string', date: 'string', availableHours: 'number' },
  settings: { partId: 'string' },
  feedback: {
    id: 'string', partId: 'string', title: 'string', body: 'string',
    category: 'string', status: 'string', replies: 'array',
  },
}

function validateRow(collection, data) {
  for (const [k, t] of Object.entries(SCHEMAS[collection] ?? {})) {
    const v = data?.[k]
    const ok = t === 'array' ? Array.isArray(v) : typeof v === t
    if (!ok) throw new Error(`${collection}.${k} 필드가 없거나 형식이 틀립니다.`)
  }
}

/** 게시판 쓰기 규칙: 작성자는 서버가 토큰에서 주입, 상태 변경·남의 글은 파트장만 */
function authorizeFeedback(db, o, actor) {
  const ex = getEntity(db, 'feedback', o.id)
  const isLeader = actor.role === 'LEADER'
  if (o.op === 'delete') {
    if (ex && !isLeader && ex.authorId !== actor.id) throw forbid('작성자 또는 파트장만 삭제할 수 있습니다.')
    return o
  }
  let data = o.data
  if (!ex) {
    // 신규 글 — 작성자·파트·상태를 행위자 기준으로 강제한다 (사칭·상태 선점 차단)
    data = {
      ...data, partId: actor.partId, authorId: actor.id, authorName: actor.name, status: 'REQUESTED',
      replies: (data.replies ?? []).map((r) => ({ ...r, authorId: actor.id, authorName: actor.name })),
    }
    return { ...o, data }
  }
  const isAuthor = ex.authorId === actor.id
  // 답글: 추가분은 행위자 명의로, 남의 답글 수정·삭제는 파트장만
  const exReplies = new Map((ex.replies ?? []).map((r) => [r.id, r]))
  const replies = []
  for (const r of data.replies ?? []) {
    const old = exReplies.get(r.id)
    if (!old) { replies.push({ ...r, authorId: actor.id, authorName: actor.name }); continue }
    if (JSON.stringify(old) !== JSON.stringify(r) && !isLeader && old.authorId !== actor.id) {
      throw forbid('남의 답글은 수정할 수 없습니다.')
    }
    replies.push(isLeader || old.authorId === actor.id ? r : old)
  }
  for (const [rid, old] of exReplies) {
    if (!(data.replies ?? []).some((r) => r.id === rid) && !isLeader && old.authorId !== actor.id) {
      throw forbid('남의 답글은 삭제할 수 없습니다.')
    }
  }
  if (!isLeader) {
    if (!isAuthor) {
      for (const k of ['title', 'body', 'category']) {
        if (data[k] !== ex[k]) throw forbid('남의 글은 수정할 수 없습니다.')
      }
    }
    // 상태·작성자·파트는 파트원이 바꿀 수 없다
    data = { ...data, status: ex.status, authorId: ex.authorId, authorName: ex.authorName, partId: ex.partId }
  } else {
    data = { ...data, authorId: ex.authorId, authorName: ex.authorName } // 파트장도 작성자 변조는 불가
  }
  return { ...o, data: { ...data, replies } }
}

/**
 * 변경 연산을 한 트랜잭션으로 적용한다.
 * ops: [{ op: 'upsert'|'delete', collection, id, data?, baseUpdatedAt? }]
 * actor를 주면(API 경로) 인가 규칙을 적용하고, 없으면(서버 내부) 그대로 쓴다.
 * 반환: { version, conflicts } — baseUpdatedAt이 낡은 upsert는 건너뛰고 conflicts에 담는다.
 */
export function applyOps(db, ops, actor = null) {
  const upsert = db.prepare(`INSERT INTO entities (collection, id, data, updated_at) VALUES (?, ?, ?, ?)
                             ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
  const remove = db.prepare('DELETE FROM entities WHERE collection = ? AND id = ?')
  const conflicts = []
  db.exec('BEGIN')
  try {
    for (let o of ops) {
      if (!COLLECTIONS.includes(o.collection)) throw new Error(`알 수 없는 컬렉션: ${o.collection}`)
      if (!o.id) throw new Error('id가 없습니다.')

      if (actor) {
        if (LEADER_ONLY.includes(o.collection) && actor.role !== 'LEADER') {
          throw forbid('파트장만 변경할 수 있는 항목입니다.')
        }
        if (o.collection === 'feedback') o = authorizeFeedback(db, o, actor)
        if (actor.role !== 'LEADER') {
          // 파트 경계 강제 — 다른 파트의 행은 만들지도 고치지도 지우지도 못한다
          const ex = getEntity(db, o.collection, o.id)
          const exOwner = o.collection === 'parts' ? ex?.id : ex?.partId
          if (ex && exOwner !== undefined && exOwner !== actor.partId) {
            throw forbid('다른 파트의 데이터는 변경할 수 없습니다.')
          }
          if (o.op === 'upsert') {
            const owner = o.collection === 'parts' ? o.data?.id : o.data?.partId
            if (owner !== undefined && owner !== actor.partId) {
              throw forbid('다른 파트의 데이터는 변경할 수 없습니다.')
            }
          }
        }
      }

      if (o.op === 'delete') {
        remove.run(o.collection, o.id)
        if (o.collection === 'members') {
          db.prepare('DELETE FROM credentials WHERE member_id = ?').run(o.id)
          db.prepare('DELETE FROM sessions WHERE member_id = ?').run(o.id)
        }
      } else if (o.op === 'upsert') {
        let data = o.data
        if (o.collection === 'settings') {
          // 부분 문서가 와도 기존 설정이 소실되지 않게 서버에서 병합한다
          const ex = getEntity(db, 'settings', o.id)
          if (ex) data = { ...ex, ...data }
        }
        if (o.collection === 'members') {
          // 비밀번호 해시는 엔티티에 저장하지 않는다 (credentials 테이블 전용)
          data = { ...data, passwordHash: undefined, hasPassword: undefined, mustChangePassword: undefined }
          if (data.employeeNo !== undefined) {
            if (!/^\d{6}$/.test(String(data.employeeNo))) throw new Error('사번은 숫자 6자리입니다.')
            if (employeeNoTaken(db, String(data.employeeNo), o.id)) {
              throw new Error(`이미 등록된 사번입니다: ${data.employeeNo}`)
            }
          }
        }
        validateRow(o.collection, data)
        // 낙관적 잠금 — 내가 본 이후 다른 사람이 고쳤으면 덮어쓰지 않는다.
        // 단, TASK는 공통 출발점(base)이 오면 3-way 병합해 두 사람의 편집을 모두 살린다 (공동 편집).
        if (o.baseUpdatedAt !== undefined) {
          const ex = getEntity(db, o.collection, o.id)
          if (ex && ex.updatedAt !== undefined && ex.updatedAt !== o.baseUpdatedAt) {
            if (o.collection === 'tasks' && o.base && typeof o.base === 'object') {
              data = mergeTask(o.base, ex, data)
              validateRow(o.collection, data)
            } else {
              conflicts.push({ collection: o.collection, id: o.id })
              continue
            }
          }
        }
        upsert.run(o.collection, o.id, JSON.stringify(data), nowISO())
      } else {
        throw new Error(`알 수 없는 연산: ${o.op}`)
      }
    }
    const version = bumpVersion(db)
    db.exec('COMMIT')
    return { version, conflicts }
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

export function isEmpty(db) {
  const row = db.prepare("SELECT COUNT(*) AS n FROM entities WHERE collection = 'members'").get()
  return Number(row.n) === 0
}

export const newId = () => randomUUID()
