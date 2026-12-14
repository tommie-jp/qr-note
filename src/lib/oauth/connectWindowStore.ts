// 接続の受付の読み書き (判定は connectWindow.ts。docs/138-MCP対応計画.md §3-7)
import 'server-only'
import { prisma } from '../db'
import { readUserSetting, writeUserSetting } from '../prefs/userSettingStore'
import {
  CONNECT_WINDOW_CLOSED,
  CONNECT_WINDOW_KEY,
  connectWindowValue,
  readConnectWindow,
} from './connectWindow'

// 受付を開く。閉じる時刻を返す。**もう開いていれば何もせず、いまの閉じる時刻を返す**
// (延ばさない)。同意の口は「受付を開いた後に届いた登録か」を閉じる時刻から逆算して
// 見る (connectWindow.ts の isRegisteredInWindow) ので、途中で延ばすと、同意の途中の
// 正規の登録が「受付より前の物」に変わってしまう
export async function openConnectWindow(userName: string, now: Date = new Date()): Promise<Date> {
  const current = await connectWindowUntil(userName, now)
  if (current !== null) {
    return current
  }
  const value = connectWindowValue(now)
  await writeUserSetting(userName, CONNECT_WINDOW_KEY, value)
  return new Date(value)
}

// 受付を閉じる。同意を 1 回通したときと、利用者が自分で閉じたとき
export async function closeConnectWindow(userName: string): Promise<void> {
  await writeUserSetting(userName, CONNECT_WINDOW_KEY, CONNECT_WINDOW_CLOSED)
}

// 「許可する」1 回ぶんとして受付を使い切る。使えたら閉じる時刻、もう閉じていれば null。
//
// 読んだ値と同じときだけ閉じる (比較して入れ替える)。読んでから閉じるまでの間に
// もう 1 つの「許可する」が割り込んでも、閉じられるのは片方だけなので、1 回の受付で
// 通る同意は 1 つに保たれる
export async function claimConnectWindow(userName: string, now: Date = new Date()): Promise<Date | null> {
  const value = await readUserSetting(userName, CONNECT_WINDOW_KEY)
  const until = readConnectWindow(value, now)
  if (value === null || until === null) {
    return null
  }
  const { count } = await prisma.userSetting.updateMany({
    where: { userName, key: CONNECT_WINDOW_KEY, value },
    data: { value: CONNECT_WINDOW_CLOSED },
  })
  return count === 1 ? until : null
}

// その利用者の受付を閉じる時刻。閉じていれば null
export async function connectWindowUntil(userName: string, now: Date = new Date()): Promise<Date | null> {
  return readConnectWindow(await readUserSetting(userName, CONNECT_WINDOW_KEY), now)
}

// 誰かの受付が開いているか。登録口が見る — 叩くのは Claude のサーバで、誰のための
// 登録かはまだ分からない (分かるのは同意の画面でログインした人が押したとき)
export async function isAnyConnectWindowOpen(now: Date = new Date()): Promise<boolean> {
  const rows = await prisma.userSetting.findMany({
    where: { key: CONNECT_WINDOW_KEY, value: { not: CONNECT_WINDOW_CLOSED } },
    select: { value: true },
  })
  return rows.some((row) => readConnectWindow(row.value, now) !== null)
}
