// 실행 진입점 — PORT, DB_FILE, STATIC_DIR, BACKUP_DIR, BACKUP_KEEP 환경변수로 설정
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.js'
import { backupDb } from './db.js'

const here = dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.PORT ?? 3100)
const dbFile = resolve(process.env.DB_FILE ?? join(here, '..', 'data', 'app.db'))
const staticDir = process.env.STATIC_DIR ? resolve(process.env.STATIC_DIR) : resolve(here, '..', 'dist')

mkdirSync(dirname(dbFile), { recursive: true })
const { server, db } = createApp({ dbFile, staticDir })

// 자동 백업 — 기동 직후 1회 + 24시간마다, 기본 14세대 보관 (WAL 포함 전체 스냅샷)
if (dbFile !== ':memory:') {
  const backupDir = process.env.BACKUP_DIR ? resolve(process.env.BACKUP_DIR) : join(dirname(dbFile), 'backups')
  const keep = Number(process.env.BACKUP_KEEP ?? 14)
  const runBackup = () => {
    try {
      console.log(`  BACKUP : ${backupDb(db, backupDir, keep)}`)
    } catch (e) {
      console.error('  BACKUP 실패:', e?.message ?? e)
    }
  }
  runBackup()
  setInterval(runBackup, 24 * 60 * 60 * 1000).unref()
}

server.listen(port, () => {
  console.log(`[ai-task-manager] http://localhost:${port}`)
  console.log(`  DB     : ${dbFile}`)
  console.log(`  STATIC : ${staticDir}`)
})

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { server.close(() => process.exit(0)) })
}
