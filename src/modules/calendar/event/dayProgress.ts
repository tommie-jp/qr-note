// 月のマスの日付の右に出す、その日の予定の進み具合 (docs/126 §1-21・§1-43)。
// 済みでもキャンセルでもない予定が無ければ ✓、あれば「残n」。予定が 1 件も無い日は、今日までなら ✓、
// 未来の日は何も出さない (まだ来ていない日を「片づいた」とは言えない)。
// 日付は YYYY-MM-DD なので文字列の大小で前後を比べられる。
// 複数日の予定は、掛かっている日のどれでも 1 件と数える (eventsByDay の並びのまま)
import { isClosed } from './monthLayout'

export type DayProgress = { kind: 'done' } | { kind: 'left'; count: number }

export function dayProgress(
  events: readonly { done?: boolean; cancelled?: boolean }[],
  day: string,
  today: string,
): DayProgress | null {
  if (events.length === 0 && day > today) {
    return null
  }
  const left = events.filter((event) => !isClosed(event)).length
  return left === 0 ? { kind: 'done' } : { kind: 'left', count: left }
}
