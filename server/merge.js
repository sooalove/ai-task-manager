// 동시 편집 병합 — 노션식 공동 편집의 핵심.
// base(두 편집의 공통 출발점) · ours(서버에 먼저 반영된 문서) · theirs(지금 들어온 문서)를
// 3-way로 합쳐, 서로 다른 곳을 고친 두 사람의 작업이 모두 남게 한다.
// 같은 곳을 다르게 고친 경우만 나중 편집(theirs)이 이긴다.

const lines = (s) => String(s ?? '').split('\n')
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** LCS 매칭 쌍 [aIdx, bIdx][] — O(n·m). 문서 줄 수 규모에는 충분하다 */
function lcsPairs(a, b) {
  const n = a.length
  const m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const pairs = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pairs.push([i, j])
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++
    else j++
  }
  return pairs
}

/** 줄 단위 diff3 병합 */
export function mergeText(baseText, oursText, theirsText) {
  const base = lines(baseText)
  const ours = lines(oursText)
  const theirs = lines(theirsText)
  const mo = new Map(lcsPairs(base, ours))
  const mt = new Map(lcsPairs(base, theirs))
  const eq = (x, y) => x.length === y.length && x.every((v, k) => v === y[k])
  const out = []
  let i = 0
  let o = 0
  let t = 0
  for (;;) {
    // 다음 안정점: 양쪽 모두에 살아남은 base 줄
    let l = i
    while (l < base.length && !(mo.has(l) && mt.has(l))) l++
    const oEnd = l < base.length ? mo.get(l) : ours.length
    const tEnd = l < base.length ? mt.get(l) : theirs.length
    const bc = base.slice(i, l)
    const oc = ours.slice(o, oEnd)
    const tc = theirs.slice(t, tEnd)
    if (eq(oc, bc)) out.push(...tc)
    else if (eq(tc, bc) || eq(oc, tc)) out.push(...oc)
    else out.push(...tc) // 같은 구간을 서로 다르게 고침 — 나중 편집 우선
    if (l >= base.length) break
    out.push(base[l])
    i = l + 1
    o = oEnd + 1
    t = tEnd + 1
  }
  return out.join('\n')
}

/** 체크리스트를 항목 id 기준으로 병합한다. 순서는 theirs 우선, ours만 추가한 항목은 뒤에 */
export function mergeChecklist(base, ours, theirs) {
  const by = (arr) => new Map(arr.map((c) => [c.id, c]))
  const b = by(base)
  const o = by(ours)
  const t = by(theirs)
  const mergeItem = (id) => {
    const bi = b.get(id)
    const oi = o.get(id)
    const ti = t.get(id)
    if (!bi) return ti ?? oi // 새로 추가된 항목
    if (!oi && !ti) return null // 양쪽 모두 삭제
    if (!oi) return same(ti, bi) ? null : ti // 한쪽 삭제 — 다른 쪽이 고쳤으면 살린다
    if (!ti) return same(oi, bi) ? null : oi
    if (same(ti, bi)) return oi
    if (same(oi, bi)) return ti
    return {
      ...oi,
      id,
      text: ti.text !== bi.text ? ti.text : oi.text,
      done: ti.done !== bi.done ? ti.done : oi.done,
    }
  }
  const out = []
  const seen = new Set()
  for (const c of theirs) {
    seen.add(c.id)
    const m = mergeItem(c.id)
    if (m) out.push(m)
  }
  for (const c of ours) {
    if (seen.has(c.id)) continue
    seen.add(c.id)
    const m = mergeItem(c.id)
    if (m) out.push(m)
  }
  return out
}

/** TASK 문서 병합 — description·checklist는 내용 병합, 그 외 필드는 바꾼 쪽 값 유지 */
export function mergeTask(base, ours, theirs) {
  const merged = {}
  const keys = new Set([...Object.keys(base ?? {}), ...Object.keys(ours ?? {}), ...Object.keys(theirs ?? {})])
  keys.delete('description')
  keys.delete('checklist')
  for (const k of keys) {
    // theirs가 안 고친 필드는 ours(상대방) 값 유지, 고친 필드는 theirs(나중 편집) 우선
    merged[k] = same(theirs?.[k], base?.[k]) ? ours?.[k] : theirs?.[k]
  }
  const bd = base?.description
  const od = ours?.description
  const td = theirs?.description
  const description = same(od ?? '', bd ?? '') ? td
    : same(td ?? '', bd ?? '') ? od
      : mergeText(bd ?? '', od ?? '', td ?? '')
  if (description !== undefined && description !== '') merged.description = description
  const bc = Array.isArray(base?.checklist) ? base.checklist : []
  const oc = Array.isArray(ours?.checklist) ? ours.checklist : []
  const tc = Array.isArray(theirs?.checklist) ? theirs.checklist : []
  merged.checklist = same(tc, bc) ? oc : same(oc, bc) ? tc : mergeChecklist(bc, oc, tc)
  return merged
}
