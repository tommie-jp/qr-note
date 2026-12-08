// 日の一覧の見出しに添える、今日からの隔たり (docs/126 §1-42)。
// 「(今日)」「(昨日)」「(明日)」、それより離れたら「(3日前)」「(12日後)」。
// 日付は JST の暦日 (YYYY-MM-DD) どうしで数える
const DAY_MS = 86_400_000

export function relativeDayLabel(day: string, today: string): string {
  const diff = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS)
  if (diff === 0) {
    return '(今日)'
  }
  if (diff === -1) {
    return '(昨日)'
  }
  if (diff === 1) {
    return '(明日)'
  }
  return diff < 0 ? `(${-diff}日前)` : `(${diff}日後)`
}
