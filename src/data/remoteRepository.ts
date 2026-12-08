import type { AppData, Repository } from './repository'
import { emptyData, SCHEMA_VERSION } from './repository'

/** 서버와 주고받는 공유 컬렉션 — 세션(로그인 정보)은 공유하지 않는다 */
export const SHARED_COLLECTIONS = [
  'parts', 'members', 'tasks', 'templates', 'capacityOverrides', 'settings', 'feedback',
] as const
export type SharedCollection = (typeof SHARED_COLLECTIONS)[number]

const ID_FIELD: Partial<Record<SharedCollection, string>> = { settings: 'partId' }
const idOf = (c: SharedCollection, row: Record<string, unknown>) =>
  String(row[ID_FIELD[c] ?? 'id'] ?? '')

export interface Op {
  op: 'upsert' | 'delete'
  collection: SharedCollection
  id: string
  data?: unknown
}

/**
 * 두 상태를 비교해 바뀐 항목만 연산으로 만든다.
 * 전체를 덮어쓰지 않으므로, 서로 다른 항목을 고친 두 사람의 작업이 모두 남는다.
 */
export function diffState(prev: AppData | null, next: AppData): Op[] {
  const ops: Op[] = []
  for (const c of SHARED_COLLECTIONS) {
    const before = new Map<string, unknown>()
    for (const row of (prev?.[c] ?? []) as unknown as Record<string, unknown>[]) before.set(idOf(c, row), row)
    const seen = new Set<string>()
    for (const row of (next[c] ?? []) as unknown as Record<string, unknown>[]) {
      const id = idOf(c, row)
      if (!id) continue
      seen.add(id)
      const old = before.get(id)
      if (!old || JSON.stringify(old) !== JSON.stringify(row)) {
        ops.push({ op: 'upsert', collection: c, id, data: row })
      }
    }
    for (const id of before.keys()) {
      if (!seen.has(id)) ops.push({ op: 'delete', collection: c, id })
    }
  }
  return ops
}

/** 서버 상태 + 이 브라우저의 세션을 합쳐 앱이 쓰는 형태로 만든다 */
export function mergeState(shared: Partial<AppData>, session: {
  loggedInMemberId?: string; currentMemberId?: string; currentPartId?: string
}): AppData {
  const base = emptyData()
  return {
    ...base,
    ...shared,
    schemaVersion: SCHEMA_VERSION,
    ...session,
  } as AppData
}

export interface RemoteOptions {
  baseUrl?: string
  token: string
  /** 저장 묶음 지연 (ms) — 연속 편집을 한 번에 보낸다 */
  debounceMs?: number
  onRemoteChange?: (data: AppData) => void
  onError?: (message: string) => void
  onUnauthorized?: () => void
}

/**
 * 서버 저장소. 화면은 기존처럼 동기로 읽고 쓰되,
 * 실제 전송은 변경분만 모아 비동기로 보낸다.
 */
export class RemoteRepository implements Repository {
  private cache: AppData | null = null
  private pushed: AppData | null = null // 서버에 반영된 것으로 아는 마지막 상태
  private timer: ReturnType<typeof setTimeout> | null = null
  private inFlight = false
  private version = 0
  private poller: ReturnType<typeof setInterval> | null = null
  /** 서버가 알려준 내 구성원 id */
  memberId: string | undefined
  /** 초기 비밀번호 상태 — 첫 로그인에서 변경해야 한다 */
  mustChangePassword = false

  constructor(private opts: RemoteOptions) {}

  private url(path: string) { return `${this.opts.baseUrl ?? ''}${path}` }
  private headers() {
    return { 'content-type': 'application/json', authorization: `Bearer ${this.opts.token}` }
  }

  /** 첫 로드 — 렌더 전에 한 번 호출한다 */
  async prime(session: Parameters<typeof mergeState>[1]): Promise<AppData> {
    const res = await fetch(this.url('/api/state'), { headers: this.headers() })
    if (res.status === 401) { this.opts.onUnauthorized?.(); throw new Error('로그인이 필요합니다.') }
    if (!res.ok) throw new Error(`상태를 불러오지 못했습니다 (${res.status})`)
    const body = await res.json() as {
      version: number; memberId?: string; mustChangePassword?: boolean; state: Partial<AppData>
    }
    this.version = body.version
    this.memberId = body.memberId
    this.mustChangePassword = Boolean(body.mustChangePassword)
    this.cache = mergeState(body.state, session)
    this.pushed = this.cache
    return this.cache
  }

  load(): AppData | null { return this.cache }

  save(data: AppData): void {
    this.cache = data
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => { void this.flush() }, this.opts.debounceMs ?? 400)
  }

  /** 모아둔 변경분을 보낸다 */
  async flush(): Promise<void> {
    if (this.inFlight || !this.cache) return
    const ops = diffState(this.pushed, this.cache)
    if (ops.length === 0) return
    this.inFlight = true
    const attempted = this.cache
    try {
      const res = await fetch(this.url('/api/ops'), {
        method: 'POST', headers: this.headers(), body: JSON.stringify({ ops }),
      })
      if (res.status === 401) { this.opts.onUnauthorized?.(); return }
      if (!res.ok) {
        const msg = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(msg.error ?? `저장 실패 (${res.status})`)
      }
      const body = await res.json() as { version: number; state: Partial<AppData> }
      this.version = body.version
      this.pushed = attempted
      // 서버가 돌려준 최신 상태에 다른 사람의 변경이 섞여 있으면 화면에 반영
      this.applyRemote(body.state, attempted)
    } catch (e) {
      this.opts.onError?.(e instanceof Error ? e.message : String(e))
    } finally {
      this.inFlight = false
      if (this.cache && diffState(this.pushed, this.cache).length > 0) {
        this.timer = setTimeout(() => { void this.flush() }, this.opts.debounceMs ?? 400)
      }
    }
  }

  private applyRemote(shared: Partial<AppData>, localBase: AppData) {
    const merged = mergeState(shared, {
      loggedInMemberId: localBase.loggedInMemberId,
      currentMemberId: localBase.currentMemberId,
      currentPartId: localBase.currentPartId,
    })
    if (JSON.stringify(merged) === JSON.stringify(this.cache)) return
    this.cache = merged
    this.pushed = merged
    this.opts.onRemoteChange?.(merged)
  }

  /** 다른 사람이 바꾼 내용을 주기적으로 받아온다 */
  startPolling(intervalMs = 5000) {
    this.stopPolling()
    this.poller = setInterval(() => { void this.pull() }, intervalMs)
  }
  stopPolling() {
    if (this.poller) clearInterval(this.poller)
    this.poller = null
  }

  async pull(): Promise<void> {
    if (this.inFlight || !this.cache) return
    // 보낼 게 남아 있으면 먼저 보낸다 (내 변경이 덮이지 않도록)
    if (diffState(this.pushed, this.cache).length > 0) return
    try {
      const res = await fetch(this.url('/api/state'), { headers: this.headers() })
      if (res.status === 401) { this.opts.onUnauthorized?.(); return }
      if (!res.ok) return
      const body = await res.json() as { version: number; state: Partial<AppData> }
      if (body.version === this.version) return
      this.version = body.version
      this.applyRemote(body.state, this.cache)
    } catch {
      // 네트워크 일시 오류는 다음 주기에 다시 시도
    }
  }
}
