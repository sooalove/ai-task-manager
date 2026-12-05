import type { CustomField, ID } from '../types'

export type TaskCustomValues = Record<ID, ID> | undefined

export function headerFields(fields: CustomField[] | undefined): CustomField[] {
  return (fields ?? []).filter((f) => f.isHeader)
}

export function fieldOptionLabel(
  fields: CustomField[] | undefined,
  fieldId: ID,
  optionId: ID | undefined,
): string | null {
  if (!optionId) return null
  return (fields ?? []).find((f) => f.id === fieldId)?.options.find((o) => o.id === optionId)?.label ?? null
}

// 정의된 옵션 순서대로 정렬, 미지정 값은 항상 뒤로
export function compareByField(
  fields: CustomField[] | undefined,
  fieldId: ID,
  a: TaskCustomValues,
  b: TaskCustomValues,
): number {
  const options = (fields ?? []).find((f) => f.id === fieldId)?.options ?? []
  const rank = (v: TaskCustomValues) => {
    const idx = options.findIndex((o) => o.id === v?.[fieldId])
    return idx === -1 ? options.length : idx
  }
  return rank(a) - rank(b)
}

export function validateFieldDef(def: { name: string; options: { label: string }[] }): string | null {
  if (!def.name.trim()) return '속성 이름을 입력하세요.'
  if (def.options.length === 0) return '세부 항목을 1개 이상 추가하세요.'
  if (def.options.some((o) => !o.label.trim())) return '세부 항목 이름이 비어 있습니다.'
  return null
}
