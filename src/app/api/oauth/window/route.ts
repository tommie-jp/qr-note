// 接続の受付を開く / 閉じる口 (docs/138-MCP対応計画.md §3-7)。設定の画面
// (app/settings/mcp) のボタンが叩く。
//
// **開くのは「ログインし直して 10 分以内」だけ** (guardRecentLogin)。受付が開いて
// いる間に同意を押せば、外の AI に 30 日効く鍵が渡る。セッションを盗んだだけの
// 相手に開けさせない線として、パスキーの登録と同じ門にする (auth/stepUp.ts)。
// 閉じるのはいつでもよい (閉じる側に倒す操作は止めない)
import type { NextResponse } from 'next/server'
import { runCommand } from '@/lib/api/runCommand'
import { formatJstDateTime } from '@/lib/datetime'
import { logMcpEvent, pruneMcpEvents } from '@/lib/mcp/audit/eventStore'
import { requestIp } from '@/lib/mcp/audit/source'
import { readMcpStopped } from '@/lib/mcp/control/state'
import { closeConnectWindow, openConnectWindow } from '@/lib/oauth/connectWindowStore'
import { isMcpEnabled } from '@/lib/oauth/config'
import { oauthDisabled } from '@/lib/oauth/responses'
import { guardRecentLogin, guardRequest } from '@/lib/route/guard'
import { apiFail, apiOk } from '@/lib/route/respond'

export async function POST(request: Request): Promise<NextResponse> {
  if (!isMcpEnabled()) {
    return oauthDisabled()
  }
  const guard = await guardRecentLogin(request, { demo: 'deny' })
  if (!guard.ok) {
    return guard.response
  }
  return runCommand('接続の受付を開く', async () => {
    if (await readMcpStopped(guard.user)) {
      return apiFail('MCP を緊急停止しています。停止を解いてから受付を開いてください', 409)
    }
    await pruneMcpEvents()
    await logMcpEvent({ kind: 'window_open', userName: guard.user, ip: requestIp(request.headers) })
    const until = await openConnectWindow(guard.user)
    console.info(`MCP の接続の受付を開きました (user=${guard.user})`)
    // 時刻はここで文字列にして返す (サーバとブラウザで書式がずれないように)
    return apiOk({ openUntil: formatJstDateTime(until) })
  })
}

export async function DELETE(request: Request): Promise<NextResponse> {
  if (!isMcpEnabled()) {
    return oauthDisabled()
  }
  const guard = await guardRequest(request, { demo: 'deny' })
  if (!guard.ok) {
    return guard.response
  }
  return runCommand('接続の受付を閉じる', async () => {
    await closeConnectWindow(guard.user)
    await logMcpEvent({ kind: 'window_close', userName: guard.user, ip: requestIp(request.headers) })
    return apiOk({ openUntil: null })
  })
}
