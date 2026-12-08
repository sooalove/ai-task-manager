// SQLite 스키마와 질의 — Node 24 내장 node:sqlite (네이티브 빌드 없음)
import { DatabaseSync } from 'node:sqlite'
import { randomUUID, scryptSync, randomBytes, timingSafeEqual } from 'node:crypto'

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
export function readState(db) {
  const state = {}
  for (const c of COLLECTIONS) state[c] = []
  const rows = db.prepare('SELECT collection, data FROM entities').all()
  for (const r of rows) {
    if (!state[r.collection]) continue
    state[r.collection].push(JSON.parse(r.data))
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

/**
 * 변경 연산을 한 트랜잭션으로 적용한다.
 * ops: [{ op: 'upsert'|'delete', collection, id, data? }]
 */
export function applyOps(db, ops) {
  const upsert = db.prepare(`INSERT INTO entities (collection, id, data, updated_at) VALUES (?, ?, ?, ?)
                             ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
  const remove = db.prepare('DELETE FROM entities WHERE collection = ? AND id = ?')
  db.exec('BEGIN')
  try {
    for (const o of ops) {
      if (!COLLECTIONS.includes(o.collection)) throw new Error(`알 수 없는 컬렉션: ${o.collection}`)
      if (!o.id) throw new Error('id가 없습니다.')
      if (o.op === 'delete') {
        remove.run(o.collection, o.id)
        if (o.collection === 'members') {
          db.prepare('DELETE FROM credentials WHERE member_id = ?').run(o.id)
          db.prepare('DELETE FROM sessions WHERE member_id = ?').run(o.id)
        }
      } else if (o.op === 'upsert') {
        // 비밀번호 해시는 엔티티에 저장하지 않는다 (credentials 테이블 전용)
        let data = o.data
        if (o.collection === 'members') {
          data = { ...o.data, passwordHash: undefined, hasPassword: undefined, mustChangePassword: undefined }
          if (data.employeeNo !== undefined && !/^\d{6}$/.test(String(data.employeeNo))) {
            throw new Error('사번은 숫자 6자리입니다.')
          }
        }
        upsert.run(o.collection, o.id, JSON.stringify(data), nowISO())
      } else {
        throw new Error(`알 수 없는 연산: ${o.op}`)
      }
    }
    const version = bumpVersion(db)
    db.exec('COMMIT')
    return version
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
