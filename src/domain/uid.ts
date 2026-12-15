/**
 * ID 생성 — crypto.randomUUID는 보안 컨텍스트(HTTPS·localhost)에서만 존재한다.
 * 사내망 http://서버IP 접속에서도 깨지지 않도록 getRandomValues 기반 v4 폴백을 둔다.
 */
export function newId(): string {
  const c = globalThis.crypto as Crypto | undefined
  if (c?.randomUUID) return c.randomUUID()
  if (c?.getRandomValues) {
    const b = c.getRandomValues(new Uint8Array(16))
    b[6] = (b[6] & 0x0f) | 0x40 // version 4
    b[8] = (b[8] & 0x3f) | 0x80 // variant 10
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
  }
  // 마지막 보루 — 구형 환경. 충돌 확률은 낮고, 서버가 id 유일성을 요구하지도 않는다
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}
