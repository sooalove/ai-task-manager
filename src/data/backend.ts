/** 서버 모드 연결 — 토큰은 이 브라우저에만 보관한다 (사용자끼리 섞이지 않게) */
const TOKEN_KEY = 'ai-task-manager.session'

let serverMode = false
/** 서버에 연결된 상태인지 — 비밀번호 처리 등 분기 지점에서 쓴다 */
export const isServerMode = () => serverMode
export const setServerMode = (on: boolean) => { serverMode = on }

export interface ServerMember {
  id: string
  partId: string
  name: string
  role: 'LEADER' | 'MEMBER'
  hasPassword: boolean
}

export const getToken = (): string | null => {
  try { return window.localStorage.getItem(TOKEN_KEY) } catch { return null }
}
export const setToken = (token: string | null) => {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token)
    else window.localStorage.removeItem(TOKEN_KEY)
  } catch { /* 저장 불가 환경(프라이빗 모드 등)에서는 세션이 유지되지 않을 뿐 */ }
}

async function call<T>(path: string, init?: RequestInit & { auth?: boolean }): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (init?.auth !== false) {
    const t = getToken()
    if (t) headers.authorization = `Bearer ${t}`
  }
  const res = await fetch(path, { ...init, headers: { ...headers, ...(init?.headers as object) } })
  const body = await res.json().catch(() => ({})) as T & { error?: string }
  if (!res.ok) throw new Error(body.error ?? `요청 실패 (${res.status})`)
  return body
}

/** 서버가 붙어 있는지 — 없으면 브라우저 저장(단독 사용) 모드로 동작한다 */
export async function probeServer(): Promise<{ available: boolean; empty: boolean }> {
  try {
    const r = await fetch('/api/health', { headers: { accept: 'application/json' } })
    if (!r.ok) return { available: false, empty: false }
    const body = await r.json() as { ok?: boolean; empty?: boolean }
    return { available: Boolean(body.ok), empty: Boolean(body.empty) }
  } catch {
    return { available: false, empty: false }
  }
}

export const fetchRoster = () =>
  call<{ members: ServerMember[]; parts: { id: string; name: string }[] }>('/api/members', { auth: false })

export async function serverSetup(input: { partName: string; leaderName: string; employeeNo: string }) {
  const r = await call<{ token: string; memberId: string; partId: string; mustChangePassword: boolean }>('/api/setup', {
    method: 'POST', auth: false, body: JSON.stringify(input),
  })
  setToken(r.token)
  return r
}

export async function serverLogin(memberId: string, password: string) {
  const r = await call<{ token: string; memberId: string; mustChangePassword: boolean }>('/api/auth/login', {
    method: 'POST', auth: false, body: JSON.stringify({ memberId, password }),
  })
  setToken(r.token)
  return r
}

export async function serverLogout() {
  try { await call('/api/auth/logout', { method: 'POST' }) } finally { setToken(null) }
}

/** 비밀번호 — password가 null이면 파트장 초기화(사번1234!로 되돌림) */
export const serverSetPassword = (memberId: string, password: string | null) =>
  call<{ ok: true; initialPassword?: string }>('/api/members/password', {
    method: 'POST', body: JSON.stringify({ memberId, password }),
  })

export const serverAddMember = (input: { name: string; employeeNo: string; role: 'LEADER' | 'MEMBER' }) =>
  call<{ memberId: string; initialPassword: string }>('/api/members', {
    method: 'POST', body: JSON.stringify(input),
  })

export const serverSetEmployeeNo = (memberId: string, employeeNo: string) =>
  call<{ ok: true; initialPassword: string }>('/api/members/employee-no', {
    method: 'POST', body: JSON.stringify({ memberId, employeeNo }),
  })

export const fetchMe = () => call<{ memberId: string }>('/api/auth/me')

// ── 서버 백업 (파트장 전용)
export interface ServerBackup { name: string; kind: string; size: number; mtime: number }
export const serverBackupNow = () => call<{ file: string }>('/api/backup', { method: 'POST' })
export const serverListBackups = () => call<{ backups: ServerBackup[] }>('/api/backups')
