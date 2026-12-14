// 空いている時間を探す (MCP の find_free_time。docs/138 §4-3)。DB にも
// React にも触らない純関数。時刻は JST 固定 (event/eventTime.ts と同じ)。
//
// 塞ぐのは時刻のある、済みでない予定だけ。終日の予定 (誕生日・祝日の印など) は
// 時間を塞がないとみなし、呼ぶ側が別に並べて見せる
import { addDays, jstDate, jstParts } from '../event/eventTime'

const MINUTE_MS = 60 * 1000

export interface BusySpan {
  start: Date
  end: Date
}

export interface FreeTimeQuery {
  // YYYY-MM-DD (JST)。両端を含む
  from: string
  to: string
  // 1 日のうち探す範囲。分 (0〜1440)。dayEnd は含まない
  dayStartMinutes: number
  dayEndMinutes: number
  durationMinutes: number
  // これより前は探さない (過ぎた時間を空きと言わない)
  now: Date
}

export interface FreeSlot {
  date: string
  // HH:MM (JST)。end は 24:00 になりうる
  start: string
  end: string
  minutes: number
}

// 過ぎた時間の切り上げの刻み。10:03 から空きと言われても使いにくい
const ROUND_MINUTES = 5

function roundUp(at: Date): Date {
  const step = ROUND_MINUTES * MINUTE_MS
  return new Date(Math.ceil(at.getTime() / step) * step)
}

function clockOf(date: string, at: Date): string {
  const parts = jstParts(at)
  // その日の終わり (翌日の 00:00) は 24:00 と書く
  return parts.date === date ? parts.time : '24:00'
}

export function findFreeSlots(busy: readonly BusySpan[], query: FreeTimeQuery): FreeSlot[] {
  const sorted = [...busy].sort((a, b) => a.start.getTime() - b.start.getTime())
  const notBefore = roundUp(query.now)
  const slots: FreeSlot[] = []
  for (let date = query.from; date <= query.to; date = addDays(date, 1)) {
    const midnight = jstDate(date).getTime()
    let cursor = Math.max(midnight + query.dayStartMinutes * MINUTE_MS, notBefore.getTime())
    const dayEnd = midnight + query.dayEndMinutes * MINUTE_MS
    const push = (until: number): void => {
      const minutes = Math.floor((until - cursor) / MINUTE_MS)
      if (minutes >= query.durationMinutes) {
        slots.push({ date, start: clockOf(date, new Date(cursor)), end: clockOf(date, new Date(until)), minutes })
      }
    }
    for (const span of sorted) {
      if (cursor >= dayEnd) {
        break
      }
      const start = span.start.getTime()
      const end = span.end.getTime()
      if (end <= cursor || start >= dayEnd) {
        continue
      }
      if (start > cursor) {
        push(Math.min(start, dayEnd))
      }
      cursor = Math.max(cursor, end)
    }
    if (cursor < dayEnd) {
      push(dayEnd)
    }
  }
  return slots
}
