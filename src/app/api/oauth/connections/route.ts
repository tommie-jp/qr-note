// いまの接続 (発行済みのトークン) を全部切る口 (docs/138-MCP対応計画.md §3-7)。
// 設定の画面 (app/settings/mcp) の「すべての接続を切る」が叩く。
//
// 心当たりの無い同意を押してしまったときに、Claude の側の操作を待たずに
// このサイトだけで止められるようにする。MCP の URL の鍵も作り直す (URL を知られた
// 恐れがあるときの手当て。urlKey.ts)。受付も一緒に閉じ、まだ引き換えられていない
// 認可コードも捨てる (残すと、許可した直後の 5 分はそこから新しいトークンが出る。
// コードの控えは「許可」の口・トークンの口と同じ api の束の記憶にある)。
// 止める側に倒す操作なので、門はログインと同じ出所だけ (再認証は求めない)
import type { NextResponse } from 'next/server'
import { runCommand } from '@/lib/api/runCommand'
import { logMcpEvent } from '@/lib/mcp/audit/eventStore'
import { requestIp } from '@/lib/mcp/audit/source'
import { dropCodesOf } from '@/lib/oauth/codeStore'
import { closeConnectWindow } from '@/lib/oauth/connectWindowStore'
import { isMcpEnabled, mcpResourceUrl } from '@/lib/oauth/config'
import { oauthDisabled } from '@/lib/oauth/responses'
import { revokeAllTokens } from '@/lib/oauth/store'
import { rotateMcpUrlKey } from '@/lib/oauth/urlKeyStore'
import { guardRequest } from '@/lib/route/guard'
import { apiOk } from '@/lib/route/respond'

export async function DELETE(request: Request): Promise<NextResponse> {
  if (!isMcpEnabled()) {
    return oauthDisabled()
  }
  const guard = await guardRequest(request, { demo: 'deny' })
  if (!guard.ok) {
    return guard.response
  }
  return runCommand('MCP の接続を切る', async () => {
    await closeConnectWindow(guard.user)
    dropCodesOf(guard.user)
    const revokedTokens = await revokeAllTokens(guard.user)
    const url = mcpResourceUrl(await rotateMcpUrlKey(guard.user))
    await logMcpEvent({ kind: 'revoke_all', userName: guard.user, ip: requestIp(request.headers) })
    console.info(`MCP の接続をすべて切りました (user=${guard.user}, トークン ${revokedTokens} 件)`)
    return apiOk({ revokedTokens, url })
  })
}
