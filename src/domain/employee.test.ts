import { describe, expect, it } from 'vitest'
import { initialPasswordFor, validateEmployeeNo, validateNewPassword } from './employee'

describe('사번 규칙', () => {
  it('숫자 6자리만 허용한다', () => {
    expect(validateEmployeeNo('123456')).toBeNull()
    expect(validateEmployeeNo('12345')).toBe('사번은 숫자 6자리입니다.')
    expect(validateEmployeeNo('1234567')).toBe('사번은 숫자 6자리입니다.')
    expect(validateEmployeeNo('12a456')).toBe('사번은 숫자 6자리입니다.')
    expect(validateEmployeeNo('')).toBe('사번을 입력하세요.')
    expect(validateEmployeeNo(undefined)).toBe('사번을 입력하세요.')
  })

  it('앞뒤 공백은 다듬어서 본다', () => {
    expect(validateEmployeeNo(' 123456 ')).toBeNull()
  })
})

describe('초기 비밀번호', () => {
  it('사번 + 1234! 형식이다', () => {
    expect(initialPasswordFor('123456')).toBe('1234561234!')
  })

  it('새 비밀번호는 8자 이상이고 초기 비밀번호와 달라야 한다', () => {
    expect(validateNewPassword('1234561234!', '123456')).toBe('초기 비밀번호와 다른 비밀번호로 바꿔주세요.')
    expect(validateNewPassword('short1', '123456')).toMatch(/8자 이상/)
    expect(validateNewPassword('newpass123', '123456')).toBeNull()
  })
})
