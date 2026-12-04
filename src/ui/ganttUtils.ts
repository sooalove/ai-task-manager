export function barSpan(
  view: { startDate: string; endDate: string },
  days: string[],
): { col: number; span: number } | null {
  if (days.length === 0) return null
  const first = days[0]
  const last = days[days.length - 1]
  if (view.endDate < first || view.startDate > last) return null
  const startIdx = days.findIndex((d) => d >= view.startDate)
  let endIdx = 0
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i] <= view.endDate) { endIdx = i; break }
  }
  return { col: startIdx + 1, span: endIdx - startIdx + 1 }
}
