// 予定のツールだけが使う引数の読み方 (日付・時刻・優先度)。汎用の読み方は
// lib/mcp/args.ts。純関数
import { optionalString } from '@/lib/mcp/args'
import { ToolError } from '@/lib/mcp/types'
import { isEventPriority, normalizeDate, normalizeTime, PRIORITY_VALUES, type EventPriority } from '../event/parseEvent'

export function optionalDate(args: Record<string, unknown>, key: string): string | undefined {
  const raw = optionalString(args, key, 10)
  if (raw === undefined) {
    return undefined
  }
  const date = normalizeDate(raw)
  if (date === null) {
    throw new ToolError(`${key} は実在する日付を YYYY-MM-DD で渡してください (受け取った値: ${raw})`)
  }
  return date
}

export function requiredDate(args: Record<string, unknown>, key: string): string {
  const date = optionalDate(args, key)
  if (date === undefined) {
    throw new ToolError(`${key} を YYYY-MM-DD で渡してください`)
  }
  return date
}

export function optionalTime(args: Record<string, unknown>, key: string): string | undefined {
  const raw = optionalString(args, key, 5)
  if (raw === undefined) {
    return undefined
  }
  const time = normalizeTime(raw)
  if (time === null) {
    throw new ToolError(`${key} は 24 時間制の HH:MM で渡してください (受け取った値: ${raw})`)
  }
  return time
}

// 1 日の範囲の端 (分)。24:00 だけは 1 日の終わりとして読む
export function optionalClockMinutes(args: Record<string, unknown>, key: string, fallback: number): number {
  const raw = optionalString(args, key, 5)
  if (raw === undefined) {
    return fallback
  }
  if (raw === '24:00') {
    return 24 * 60
  }
  const time = normalizeTime(raw)
  if (time === null) {
    throw new ToolError(`${key} は HH:MM (00:00〜24:00) で渡してください (受け取った値: ${raw})`)
  }
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

export function optionalPriority(args: Record<string, unknown>): EventPriority | undefined {
  const value = args.priority
  if (value === undefined || value === null) {
    return undefined
  }
  if (!isEventPriority(value)) {
    throw new ToolError(`priority は ${PRIORITY_VALUES.join('・')} のどれかで渡してください`)
  }
  return value
}
