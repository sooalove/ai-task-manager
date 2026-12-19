// 실행 진입점 — PORT, DB_FILE, STATIC_DIR, BACKUP_DIR, BACKUP_KEEP 환경변수로 설정
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { createApp } from './app.js'
import { backupDb } from './db.js'

const here = dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.PORT ?? 3100)
const dbFile = resolve(process.env.DB_FILE ?? join(here, '..', 'data', 'app.db'))
const staticDir = process.env.STATIC_DIR ? resolve(process.env.STATIC_DIR) : resolve(here, '..', 'dist')
const backupDir = process.env.BACKUP_DIR ? resolve(process.env.BACKUP_DIR) : join(dirname(dbFile), 'backups')
const backupKeep = Number(process.env.BACKUP_KEEP ?? 14)

mkdirSync(dirname(dbFile), { recursive: true })

// 기동 백업 — 마이그레이션이 돌기 "전"의 상태를 먼저 스냅샷으로 남긴다 (데이터 보존 규칙)
if (dbFile !== ':memory:' && existsSync(dbFile)) {
  const raw = new DatabaseSync(dbFile)
  try {
    console.log(`  BACKUP : ${backupDb(raw, backupDir, backupKeep, 'startup')} (기동 전 스냅샷)`)
  } catch (e) {
    console.error('  BACKUP 실패:', e?.message ?? e)
  } finally {
    raw.close()
  }
}

const { server, db } = createApp({ dbFile, staticDir, backupDir, backupKeep })

// 이후 24시간마다 운영 중 백업 (WAL 포함 전체 스냅샷, 기본 14세대 보관)
if (dbFile !== ':memory:') {
  setInterval(() => {
    try {
      console.log(`  BACKUP : ${backupDb(db, backupDir, backupKeep, 'daily')}`)
    } catch (e) {
      console.error('  BACKUP 실패:', e?.message ?? e)
    }
  }, 24 * 60 * 60 * 1000).unref()
}

server.listen(port, () => {
  console.log(`[ai-task-manager] http://localhost:${port}`)
  console.log(`  DB     : ${dbFile}`)
  console.log(`  STATIC : ${staticDir}`)
})

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { server.close(() => process.exit(0)) })
}
