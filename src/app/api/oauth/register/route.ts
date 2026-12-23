// 動的クライアント登録の口 (docs/138-MCP対応計画.md §3-1)。Claude のサーバが直接叩く。
// 門番 (proxy) は素通しし (lib/oauth/paths.ts)、接続の受付 (利用者が設定の画面で
// 開いた 10 分) と届け先の許可リストで絞る
import type { NextResponse } from 'next/server'
import { runCommand } from '@/lib/api/runCommand'
import { logMcpEvent, mergeMcpEvent } from '@/lib/mcp/audit/eventStore'
import { requestIp } from '@/lib/mcp/audit/source'
import { isAnyConnectWindowOpen } from '@/lib/oauth/connectWindowStore'
import { extraRedirectUris, isMcpEnabled } from '@/lib/oauth/config'
import { handleRegistration } from '@/lib/oauth/registration'
import { oauthDisabled } from '@/lib/oauth/responses'
import { registerClient } from '@/lib/oauth/store'
import { readJsonObject } from '@/lib/route/parse'

export async function POST(request: Request): Promise<NextResponse> {
  if (!isMcpEnabled()) {
    return oauthDisabled()
  }
  const body = await readJsonObject(request)
  const response = await runCommand('OAuth のクライアント登録', () =>
    handleRegistration(body, {
      registerClient,
      isConnectWindowOpen: () => isAnyConnectWindowOpen(),
      extraRedirectUris: extraRedirectUris(),
      now: () => new Date(),
    }),
  )
  await record(request, body, response.status)
  return response
}

// 申し込みの記録。誰の接続になるかはまだ分からない (userName は '')。断った物は
// 誰でも起こせるので 1 行にまとめ、名前は載せない
async function record(request: Request, body: Record<string, unknown> | null, status: number): Promise<void> {
  const event = { kind: 'register' as const, userName: '', ip: requestIp(request.headers) }
  if (status >= 400) {
    await mergeMcpEvent({ ...event, ok: false })
    return
  }
  const name = body?.client_name
  await logMcpEvent({ ...event, clientName: typeof name === 'string' ? name : null })
}
