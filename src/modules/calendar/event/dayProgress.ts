// 月のマスの日付の右に出す、その日の予定の進み具合 (docs/126 §1-21・§1-43)。
// 済みでない予定が無ければ ✓ (予定が 1 件も無い日も含む)、あれば「残n」。
// 複数日の予定は、掛かっている日のどれでも 1 件と数える (eventsByDay の並びのまま)
export type DayProgress = { kind: 'done' } | { kind: 'left'; count: number }

export function dayProgress(events: readonly { done?: boolean }[]): DayProgress {
  const left = events.filter((event) => event.done !== true).length
  return left === 0 ? { kind: 'done' } : { kind: 'left', count: left }
}
