// MCP の緊急停止と読み取り専用の切り替え (docs/142 §4)。設定と記録の画面の
// ボタンが叩く。
//
// **止める側はいつでも、動かす側 (再開・書き込みを許す) はログインし直して
// 10 分以内だけ。** 盗んだセッションで、止めた物を動かせないようにする。
// seen は記録を見た印 (メニューの印を消す)
import type { NextResponse } from 'next/server'
import { runCommand } from '@/lib/api/runCommand'
import { logMcpEvent } from '@/lib/mcp/audit/eventStore'
import { requestIp } from '@/lib/mcp/audit/source'
import { markMcpSeen, readMcpControl, setMcpReadOnly, setMcpStopped } from '@/lib/mcp/control/state'
import { dropCodesOf } from '@/lib/oauth/codeStore'
import { isMcpEnabled } from '@/lib/oauth/config'
import { closeConnectWindow } from '@/lib/oauth/connectWindowStore'
import { oauthDisabled } from '@/lib/oauth/responses'
import { guardRecentLogin, guardRequest } from '@/lib/route/guard'
import { readJsonObject } from '@/lib/route/parse'
import { apiFail, apiOk } from '@/lib/route/respond'

const ACTIONS = ['stop', 'resume', 'readonly_on', 'readonly_off', 'seen'] as const
type Action = (typeof ACTIONS)[number]

const isAction = (value: unknown): value is Action => (ACTIONS as readonly unknown[]).includes(value)
// 閉じた物を開ける操作
const opens = (action: Action): boolean => action === 'resume' || action === 'readonly_off'

async function stop(user: string): Promise<void> {
  await setMcpStopped(user, true)
  // 受付と未引き換えの認可コードも捨てる (停止中に新しい接続を作らせない)
  await closeConnectWindow(user)
  dropCodesOf(user)
}

const APPLY: Readonly<Record<Action, (user: string) => Promise<unknown>>> = {
  stop,
  resume: (user) => setMcpStopped(user, false),
  readonly_on: (user) => setMcpReadOnly(user, 'manual'),
  readonly_off: (user) => setMcpReadOnly(user, null),
  seen: (user) => markMcpSeen(user),
}

export async function POST(request: Request): Promise<NextResponse> {
  if (!isMcpEnabled()) {
    return oauthDisabled()
  }
  const action = (await readJsonObject(request))?.action
  if (!isAction(action)) {
    return apiFail('操作が正しくありません', 400)
  }
  const guard = await (opens(action) ? guardRecentLogin : guardRequest)(request, { demo: 'deny' })
  if (!guard.ok) {
    return guard.response
  }
  return runCommand('MCP の状態の切り替え', async () => {
    await APPLY[action](guard.user)
    if (action !== 'seen') {
      await logMcpEvent({ kind: action, userName: guard.user, ip: requestIp(request.headers) })
    }
    return apiOk(await readMcpControl(guard.user))
  })
}
