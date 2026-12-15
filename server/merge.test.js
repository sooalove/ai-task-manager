// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mergeChecklist, mergeTask, mergeText } from './merge.js'

describe('mergeText — 3-way 줄 단위 병합', () => {
  it('서로 다른 곳을 고치면 둘 다 남는다', () => {
    const base = '줄1\n줄2\n줄3'
    const ours = '줄1 고침\n줄2\n줄3' // 먼저 저장된 상대방
    const theirs = '줄1\n줄2\n줄3 고침' // 지금 들어온 편집
    expect(mergeText(base, ours, theirs)).toBe('줄1 고침\n줄2\n줄3 고침')
  })

  it('한쪽만 고치면 그쪽 결과 그대로', () => {
    expect(mergeText('a\nb', 'a\nb', 'a\nb\nc')).toBe('a\nb\nc')
    expect(mergeText('a\nb', 'a2\nb', 'a\nb')).toBe('a2\nb')
  })

  it('같은 줄을 서로 다르게 고치면 나중 편집(theirs)이 이긴다', () => {
    expect(mergeText('제목', '제목-A', '제목-B')).toBe('제목-B')
  })

  it('양쪽이 같은 내용을 추가해도 중복되지 않는다', () => {
    expect(mergeText('a', 'a\nb', 'a\nb')).toBe('a\nb')
  })

  it('한쪽이 지우고 다른 쪽이 그대로면 지워진다', () => {
    expect(mergeText('a\nb\nc', 'a\nc', 'a\nb\nc')).toBe('a\nc')
  })

  it('가운데 공통 줄을 사이에 두고 양쪽이 각각 추가하면 모두 남는다', () => {
    expect(mergeText('본문', '머리\n본문', '본문\n꼬리')).toBe('머리\n본문\n꼬리')
  })
})

describe('mergeChecklist — 항목 id 기준 병합', () => {
  const B = [
    { id: '1', text: '권한 신청', done: false },
    { id: '2', text: '쿼리 작성', done: false },
  ]

  it('서로 다른 항목을 체크하면 둘 다 체크된다', () => {
    const ours = [{ ...B[0], done: true }, B[1]]
    const theirs = [B[0], { ...B[1], done: true }]
    expect(mergeChecklist(B, ours, theirs)).toEqual([
      { id: '1', text: '권한 신청', done: true },
      { id: '2', text: '쿼리 작성', done: true },
    ])
  })

  it('한쪽이 추가한 항목과 다른 쪽의 문구 수정이 둘 다 남는다', () => {
    const ours = [...B, { id: '3', text: '결과 공유', done: false }]
    const theirs = [B[0], { ...B[1], text: '쿼리 작성·검증' }]
    expect(mergeChecklist(B, ours, theirs)).toEqual([
      { id: '1', text: '권한 신청', done: false },
      { id: '2', text: '쿼리 작성·검증', done: false },
      { id: '3', text: '결과 공유', done: false },
    ])
  })

  it('한쪽이 지운 항목은 다른 쪽이 손대지 않았으면 지워진다', () => {
    expect(mergeChecklist(B, [B[1]], B)).toEqual([B[1]])
  })

  it('한쪽이 지웠어도 다른 쪽이 고쳤으면 살아남는다', () => {
    const theirs = [{ ...B[0], done: true }, B[1]]
    expect(mergeChecklist(B, [B[1]], theirs)).toEqual([{ ...B[0], done: true }, B[1]])
  })
})

describe('mergeTask — 문서 필드 병합', () => {
  const base = {
    id: 't1', partId: 'p', title: '추출', status: 'TODO', estimatedHours: 3, progress: 0,
    startDate: '2026-12-14', endDate: '2026-12-16', checklist: [], description: '본문', updatedAt: 'T0',
  }

  it('서로 다른 필드를 고치면 둘 다 남는다', () => {
    const ours = { ...base, progress: 50, updatedAt: 'T1' }
    const theirs = { ...base, description: '본문 보강', updatedAt: 'T2' }
    const m = mergeTask(base, ours, theirs)
    expect(m.progress).toBe(50)
    expect(m.description).toBe('본문 보강')
    expect(m.updatedAt).toBe('T2')
  })

  it('description은 줄 단위로 합쳐진다', () => {
    const ours = { ...base, description: '머리\n본문' }
    const theirs = { ...base, description: '본문\n꼬리' }
    expect(mergeTask(base, ours, theirs).description).toBe('머리\n본문\n꼬리')
  })

  it('checklist는 항목 단위로 합쳐진다', () => {
    const b = { ...base, checklist: [{ id: 'a', text: '하나', done: false }, { id: 'b', text: '둘', done: false }] }
    const ours = { ...b, checklist: [{ id: 'a', text: '하나', done: true }, { id: 'b', text: '둘', done: false }] }
    const theirs = { ...b, checklist: [{ id: 'a', text: '하나', done: false }, { id: 'b', text: '둘', done: true }] }
    expect(mergeTask(b, ours, theirs).checklist).toEqual([
      { id: 'a', text: '하나', done: true },
      { id: 'b', text: '둘', done: true },
    ])
  })

  it('같은 스칼라 필드를 서로 다르게 고치면 나중 편집이 이긴다', () => {
    const ours = { ...base, title: 'A' }
    const theirs = { ...base, title: 'B' }
    expect(mergeTask(base, ours, theirs).title).toBe('B')
  })

  it('상대방이 추가한 필드는 유지된다', () => {
    const ours = { ...base, plannedStarts: { '2026-12-15': '09:00' } }
    const theirs = { ...base, description: '새 본문' }
    expect(mergeTask(base, ours, theirs).plannedStarts).toEqual({ '2026-12-15': '09:00' })
  })
})
