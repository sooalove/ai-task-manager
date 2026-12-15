import { afterEach, describe, expect, it, vi } from 'vitest'
import { newId } from './uid'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

describe('newId — 보안 컨텍스트가 아니어도 동작하는 ID 생성', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('crypto.randomUUID가 있으면 그대로 쓴다', () => {
    expect(newId()).toMatch(UUID)
  })

  it('randomUUID가 없어도(http://IP 접속) getRandomValues로 v4 UUID를 만든다', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (a: Uint8Array) => { for (let i = 0; i < a.length; i++) a[i] = i * 17 % 256; return a },
    })
    expect(newId()).toMatch(UUID)
  })

  it('crypto가 아예 없어도 고유한 문자열을 만든다', () => {
    vi.stubGlobal('crypto', undefined)
    const a = newId()
    const b = newId()
    expect(a).toBeTruthy()
    expect(a).not.toBe(b)
  })
})
