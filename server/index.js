// 실행 진입점 — PORT, DB_FILE, STATIC_DIR 환경변수로 설정
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.js'

const here = dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.PORT ?? 3100)
const dbFile = resolve(process.env.DB_FILE ?? join(here, '..', 'data', 'app.db'))
const staticDir = process.env.STATIC_DIR ? resolve(process.env.STATIC_DIR) : resolve(here, '..', 'dist')

mkdirSync(dirname(dbFile), { recursive: true })
const { server } = createApp({ dbFile, staticDir })

server.listen(port, () => {
  console.log(`[ai-task-manager] http://localhost:${port}`)
  console.log(`  DB     : ${dbFile}`)
  console.log(`  STATIC : ${staticDir}`)
})

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { server.close(() => process.exit(0)) })
}
