// MCP の緊急停止・読み取り専用の状態 (docs/142 §4)。利用者の設定に置く。
//
// 環境変数 MCP_ENABLED は「機能を開けるか」で、こちらは画面からすぐ切り替える物
import 'server-only'
import { readUserSetting, writeUserSetting } from '../../prefs/userSettingStore'
import type { ReadOnlyReason } from './toolGate'

const STOPPED_KEY = 'mcpStopped'
const READ_ONLY_KEY = 'mcpReadOnly'
// 書き込みを許し直した時刻。上限の数え直しの起点
const WRITES_SINCE_KEY = 'mcpWritesSince'
// 記録の画面を最後に見た時刻。これより後の出来事にメニューの印を出す
const SEEN_KEY = 'mcpSeenAt'

const HOUR_MS = 60 * 60 * 1000

export interface McpControl {
  readonly stopped: boolean
  readonly readOnly: ReadOnlyReason | null
}

const reasonOf = (value: string | null): ReadOnlyReason | null =>
  value === 'manual' || value === 'limit' ? value : null

async function readDate(userName: string, key: string): Promise<Date> {
  const value = await readUserSetting(userName, key)
  const date = new Date(value ?? 0)
  return Number.isNaN(date.getTime()) ? new Date(0) : date
}

export async function readMcpStopped(userName: string): Promise<boolean> {
  return (await readUserSetting(userName, STOPPED_KEY)) === '1'
}

export async function readMcpReadOnly(userName: string): Promise<ReadOnlyReason | null> {
  return reasonOf(await readUserSetting(userName, READ_ONLY_KEY))
}

export async function readMcpControl(userName: string): Promise<McpControl> {
  const [stopped, readOnly] = await Promise.all([readMcpStopped(userName), readMcpReadOnly(userName)])
  return { stopped, readOnly }
}

export async function setMcpStopped(userName: string, stopped: boolean): Promise<void> {
  await writeUserSetting(userName, STOPPED_KEY, stopped ? '1' : '0')
}

export async function setMcpReadOnly(
  userName: string,
  reason: ReadOnlyReason | null,
  now: Date = new Date(),
): Promise<void> {
  if (reason === null) {
    await writeUserSetting(userName, WRITES_SINCE_KEY, now.toISOString())
  }
  await writeUserSetting(userName, READ_ONLY_KEY, reason ?? '')
}

// 上限を数え始める時刻。1 時間前か、書き込みを許し直した時刻の新しいほう
export async function writeCountSince(userName: string, now: Date = new Date()): Promise<Date> {
  const allowed = await readDate(userName, WRITES_SINCE_KEY)
  return new Date(Math.max(now.getTime() - HOUR_MS, allowed.getTime()))
}

export const readMcpSeenAt = (userName: string): Promise<Date> => readDate(userName, SEEN_KEY)

export async function markMcpSeen(userName: string, now: Date = new Date()): Promise<void> {
  await writeUserSetting(userName, SEEN_KEY, now.toISOString())
}
