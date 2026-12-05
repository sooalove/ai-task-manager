/** 사번 규칙과 초기 비밀번호 — 서버·클라이언트가 같은 규칙을 쓴다 */

export const EMPLOYEE_NO_PATTERN = /^\d{6}$/

export function validateEmployeeNo(value: string | undefined | null): string | null {
  const v = (value ?? '').trim()
  if (!v) return '사번을 입력하세요.'
  if (!EMPLOYEE_NO_PATTERN.test(v)) return '사번은 숫자 6자리입니다.'
  return null
}

/** 초기 비밀번호 = 사번 + 1234! (첫 로그인에서 반드시 변경) */
export const initialPasswordFor = (employeeNo: string): string => `${employeeNo.trim()}1234!`

export const MIN_PASSWORD_LENGTH = 8

/** 새 비밀번호 규칙 — 초기 비밀번호를 그대로 쓰는 것은 막는다 */
export function validateNewPassword(password: string, employeeNo?: string): string | null {
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    return `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상이어야 합니다.`
  }
  if (employeeNo && password === initialPasswordFor(employeeNo)) {
    return '초기 비밀번호와 다른 비밀번호로 바꿔주세요.'
  }
  return null
}
