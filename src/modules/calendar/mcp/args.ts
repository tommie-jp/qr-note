// MCP のツールの引数を読む (docs/138 §4-3)。純関数。
//
// 引数はモデルが組み立てる。JSON Schema を渡してあっても形は自分で確かめ、
// 読めないときは何が悪いかを日本語で返す (ToolError。モデルが読んで直せる)
import { ToolError } from '@/lib/mcp/types'
import { isValidItemId } from '@/lib/validation'
import { isEventPriority, normalizeDate, normalizeTime, PRIORITY_VALUES, type EventPriority } from '../event/parseEvent'

export function optionalString(args: Record<string, unknown>, key: string, max: number): string | undefined {
  const value = args[key]
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw new ToolError(`${key} は文字列で渡してください`)
  }
  if (value.length > max) {
    throw new ToolError(`${key} は ${max} 文字までです`)
  }
  return value
}

export function requiredString(args: Record<string, unknown>, key: string, max: number): string {
  const value = optionalString(args, key, max)
  if (value === undefined || value.trim() === '') {
    throw new ToolError(`${key} を渡してください`)
  }
  return value
}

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

export function optionalBoolean(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key]
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'boolean') {
    throw new ToolError(`${key} は true か false で渡してください`)
  }
  return value
}

export function optionalInteger(
  args: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | undefined {
  const value = args[key]
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new ToolError(`${key} は ${min}〜${max} の整数で渡してください`)
  }
  return value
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

export function requiredItemId(args: Record<string, unknown>): string {
  const itemId = requiredString(args, 'itemId', 64)
  if (!isValidItemId(itemId)) {
    throw new ToolError('itemId は list_events が返した値をそのまま渡してください')
  }
  return itemId
}

// 知らない引数を断る。綴りを間違えた引数 (例: notes を note) を黙って捨てると、
// 書いたつもりの内容が残らない
export function rejectUnknownKeys(args: Record<string, unknown>, known: readonly string[]): void {
  const unknown = Object.keys(args).filter((key) => !known.includes(key))
  if (unknown.length > 0) {
    throw new ToolError(`知らない引数です: ${unknown.join(', ')}。使えるのは ${known.join(', ')} です`)
  }
}
