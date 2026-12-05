import { describe, expect, it } from 'vitest'
import type { CustomField } from '../types'
import { compareByField, fieldOptionLabel, headerFields, validateFieldDef } from './customFields'

const FIELDS: CustomField[] = [
  { id: 'f1', name: '업무구분', options: [
    { id: 'o1', label: '운영' }, { id: 'o2', label: '개발' }, { id: 'o3', label: '지원' },
  ], isHeader: true },
  { id: 'f2', name: '중요도', options: [{ id: 'o4', label: '상' }, { id: 'o5', label: '하' }], isHeader: false },
]

describe('customFields', () => {
  it('headerFields는 isHeader만 돌려준다', () => {
    expect(headerFields(FIELDS).map((f) => f.id)).toEqual(['f1'])
  })

  it('fieldOptionLabel: 값이 있으면 라벨, 없으면 null', () => {
    expect(fieldOptionLabel(FIELDS, 'f1', 'o2')).toBe('개발')
    expect(fieldOptionLabel(FIELDS, 'f1', undefined)).toBeNull()
    expect(fieldOptionLabel(FIELDS, 'f9', 'o2')).toBeNull()
  })

  it('compareByField: 정의된 옵션 순서대로 정렬하고 미지정은 뒤로', () => {
    const vals: { customFields: Record<string, string> }[] = [
      { customFields: { f1: 'o3' } },
      { customFields: {} },
      { customFields: { f1: 'o1' } },
      { customFields: { f1: 'o2' } },
    ]
    const sorted = [...vals].sort((a, b) => compareByField(FIELDS, 'f1', a.customFields, b.customFields))
    expect(sorted.map((v) => v.customFields.f1)).toEqual(['o1', 'o2', 'o3', undefined])
  })

  it('validateFieldDef: 이름 필수, 옵션 1개 이상, 옵션 라벨 비어있으면 거부', () => {
    expect(validateFieldDef({ name: '', options: [{ label: 'a' }] })).not.toBeNull()
    expect(validateFieldDef({ name: '구분', options: [] })).not.toBeNull()
    expect(validateFieldDef({ name: '구분', options: [{ label: '' }] })).not.toBeNull()
    expect(validateFieldDef({ name: '구분', options: [{ label: '운영' }] })).toBeNull()
  })
})
