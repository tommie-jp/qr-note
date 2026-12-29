// 日の一覧の並び (docs/126 §1-44・§1-46)。手動 (︙ で並べた順)・優先度順・タグ順。
// DB にも React にも触らない純関数で、日の一覧・月のマス・テストが共有する
import type { CalendarPrefs } from './calendarPrefs'
import { compareDayEvents, isClosed, type DayEvent } from './monthLayout'
import { PRIORITY_VALUES } from './parseEvent'

// 並べ方。設定 (CalendarPrefs) をそのまま渡せる。tags はタグ順の組の順
export type DayOrder = Pick<CalendarPrefs, 'daySort' | 'tags'>

// 優先度の順位 (最高 0 … 最低 4)。書いていない予定は標準
function priorityRank(event: DayEvent): number {
  return PRIORITY_VALUES.indexOf(event.priority ?? 'normal')
}

// タグの順位。複数のタグを持つ予定は一覧で上にあるタグ、どれも持たなければ最後 (その他)
function tagRank(event: DayEvent, tags: readonly string[]): number {
  const at = tags.findIndex((tag) => event.tags?.includes(tag) === true)
  return at < 0 ? tags.length : at
}

// 並びを決める順位 (先の物ほど強い)。手動は順位を持たない
function ranksOf({ daySort, tags }: DayOrder, event: DayEvent): readonly number[] {
  switch (daySort) {
    case 'manual':
      return []
    case 'priority':
      return [priorityRank(event)]
    case 'tag':
      return [tagRank(event, tags), priorityRank(event)]
  }
}

// 済みとキャンセルの予定の組 (どの並びでも最後にまとめ、優先度・タグで分けない)
const CLOSED_GROUP = 'closed'

// 並べ替え (︙ のドラッグ) で動ける範囲の組。手動は済みでない予定がみな 1 つの組、
// タグ順は同じタグの同じ優先度の中
export function sortGroupOf(order: DayOrder, event: DayEvent): string {
  return isClosed(event) ? CLOSED_GROUP : ranksOf(order, event).join('/')
}

// 並びの比べ方。済みは最後 → 順位 (優先度・タグ) → 今までの並び
// (order= → 終日 → 開始時刻)。同じ組の中は手動と同じ順になる
export function compareDayEventsBy(order: DayOrder): (a: DayEvent, b: DayEvent) => number {
  return (a, b) => {
    if (!isClosed(a) && !isClosed(b)) {
      const ranksB = ranksOf(order, b)
      const diff = ranksOf(order, a)
        .map((rank, i) => rank - ranksB[i])
        .find((d) => d !== 0)
      if (diff !== undefined) {
        return diff
      }
    }
    return compareDayEvents(a, b)
  }
}

// 区切りの線を上に引く行 (itemId) と、線に添える名前 (優先度順は無し = null)。
// 線は並びの 1 番目の軸の境目だけ。済みの行の前には引かない (済みはまとめて最後)。
// タグ順は先頭の組にも名前を出す。組が 1 つだけなら何も出さない
export function groupBreaks(order: DayOrder, rows: readonly DayEvent[]): ReadonlyMap<string, string | null> {
  const open = rows.filter((row) => !isClosed(row))
  const starts = open.filter((row, i) => i === 0 || ranksOf(order, row)[0] !== ranksOf(order, open[i - 1])[0])
  if (starts.length <= 1) {
    return new Map()
  }
  return order.daySort === 'tag'
    ? new Map(starts.map((row) => [row.itemId, order.tags[tagRank(row, order.tags)] ?? 'その他']))
    : new Map(starts.slice(1).map((row) => [row.itemId, null]))
}

// 予定 id の組が並びの中で占める位置 (両端を含む)。組は並びの中で続いている
export function groupRange(order: DayOrder, rows: readonly DayEvent[], itemId: string): { first: number; last: number } {
  const target = rows.find((row) => row.itemId === itemId)
  if (target === undefined) {
    return { first: 0, last: rows.length - 1 }
  }
  const group = sortGroupOf(order, target)
  const first = rows.findIndex((row) => sortGroupOf(order, row) === group)
  const last = rows.findLastIndex((row) => sortGroupOf(order, row) === group)
  return { first, last }
}
