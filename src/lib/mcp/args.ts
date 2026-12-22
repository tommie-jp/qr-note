// MCP のツールの引数を読む (docs/138 §4-3)。純関数。予定のツールとノートのツールが
// 共有する。
//
// 引数はモデルが組み立てる。JSON Schema を渡してあっても形は自分で確かめ、
// 読めないときは何が悪いかを日本語で返す (ToolError。モデルが読んで直せる)
import { isValidItemId } from '../validation'
import { ToolError } from './types'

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

export function requiredItemId(args: Record<string, unknown>): string {
  const itemId = requiredString(args, 'itemId', 64)
  if (!isValidItemId(itemId)) {
    throw new ToolError('itemId は一覧や検索が返した値をそのまま渡してください')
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
