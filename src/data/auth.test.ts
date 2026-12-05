import { describe, expect, it } from 'vitest'
import { hashPassword } from './auth'

describe('hashPassword', () => {
  it('SHA-256 hex 다이제스트를 돌려준다', async () => {
    // 알려진 벡터: sha256('1234')
    expect(await hashPassword('1234')).toBe(
      '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4',
    )
  })

  it('다른 입력은 다른 해시', async () => {
    expect(await hashPassword('abcd')).not.toBe(await hashPassword('1234'))
  })
})
