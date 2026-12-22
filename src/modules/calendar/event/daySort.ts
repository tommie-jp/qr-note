// 日の一覧の並び (docs/126 §1-44)。手動 (︙ で並べた順) と優先度順。
// DB にも React にも触らない純関数で、日の一覧・月のマス・テストが共有する
import type { DaySort } from './calendarPrefs'
import { compareDayEvents, type DayEvent } from './monthLayout'
import { PRIORITY_VALUES } from './parseEvent'

// 優先度の順位 (最高 0 … 最低 4)。書いていない予定は標準
function priorityRank(event: DayEvent): number {
  return PRIORITY_VALUES.indexOf(event.priority ?? 'normal')
}

// 済みの予定の組 (優先度順でも済みは最後にまとめ、優先度で分けない)
const DONE_GROUP = 'done'

// 並べ替え (︙ のドラッグ) で動ける範囲の組。手動は済みでない予定がみな 1 つの組
export function sortGroupOf(sort: DaySort, event: DayEvent): string {
  if (event.done === true) {
    return DONE_GROUP
  }
  return sort === 'priority' ? (event.priority ?? 'normal') : 'all'
}

// 並びの比べ方。済みは最後 → (優先度順なら) 優先度の高い順 → 今までの並び
// (order= → 終日 → 開始時刻)。同じ優先度の中は手動と同じ順になる
export function compareDayEventsBy(sort: DaySort): (a: DayEvent, b: DayEvent) => number {
  if (sort === 'manual') {
    return compareDayEvents
  }
  return (a, b) =>
    Number(a.done === true) - Number(b.done === true) ||
    (a.done === true ? 0 : priorityRank(a) - priorityRank(b)) ||
    compareDayEvents(a, b)
}

// 優先度の境目の線を上に引く行 (itemId)。済みの行の前には引かない (済みはまとめて最後)
export function priorityBreaks(rows: readonly DayEvent[]): ReadonlySet<string> {
  const out = new Set<string>()
  rows.forEach((row, index) => {
    const prev = rows[index - 1]
    if (prev !== undefined && row.done !== true && sortGroupOf('priority', prev) !== sortGroupOf('priority', row)) {
      out.add(row.itemId)
    }
  })
  return out
}

// 予定 id の組が並びの中で占める位置 (両端を含む)。組は並びの中で続いている
export function groupRange(sort: DaySort, rows: readonly DayEvent[], itemId: string): { first: number; last: number } {
  const target = rows.find((row) => row.itemId === itemId)
  if (target === undefined) {
    return { first: 0, last: rows.length - 1 }
  }
  const group = sortGroupOf(sort, target)
  const first = rows.findIndex((row) => sortGroupOf(sort, row) === group)
  const last = rows.findLastIndex((row) => sortGroupOf(sort, row) === group)
  return { first, last }
}
