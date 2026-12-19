// 수동 백업: npm run backup — WAL 내용까지 포함한 전체 스냅샷을 data/backups에 남긴다
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backupDb, openDb } from './db.js'

const here = dirname(fileURLToPath(import.meta.url))
const dbFile = resolve(process.env.DB_FILE ?? join(here, '..', 'data', 'app.db'))
const dir = process.env.BACKUP_DIR ? resolve(process.env.BACKUP_DIR) : join(dirname(dbFile), 'backups')
const keep = Number(process.env.BACKUP_KEEP ?? 14)

const db = openDb(dbFile)
console.log('백업 완료:', backupDb(db, dir, keep, 'manual'))
