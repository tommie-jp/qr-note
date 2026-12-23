// 接続 1 つを切る口 (docs/142 §4)。設定の画面の「切る」が叩く。URL の鍵は
// ほかの接続も使うので変えない (漏れた恐れがあるときは「すべての接続を切る」)。
// 止める側の操作なので、門はログインと同じ出所だけ
import type { NextResponse } from 'next/server'
import { runCommand } from '@/lib/api/runCommand'
import { logMcpEvent } from '@/lib/mcp/audit/eventStore'
import { requestIp } from '@/lib/mcp/audit/source'
import { isMcpEnabled } from '@/lib/oauth/config'
import { oauthDisabled } from '@/lib/oauth/responses'
import { listGrants, revokeGrant } from '@/lib/oauth/store'
import { guardRequest } from '@/lib/route/guard'
import { apiFail, apiOk } from '@/lib/route/respond'

const GRANT_ID = /^[0-9a-f-]{36}$/

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ grantId: string }> },
): Promise<NextResponse> {
  if (!isMcpEnabled()) {
    return oauthDisabled()
  }
  const guard = await guardRequest(request, { demo: 'deny' })
  if (!guard.ok) {
    return guard.response
  }
  const { grantId } = await params
  if (!GRANT_ID.test(grantId)) {
    return apiFail('接続の指定が正しくありません', 400)
  }
  return runCommand('MCP の接続を 1 つ切る', async () => {
    const grant = (await listGrants(guard.user)).find((one) => one.grantId === grantId)
    const revokedTokens = await revokeGrant(guard.user, grantId)
    if (revokedTokens === 0) {
      return apiFail('その接続はもうありません。画面を開き直してください', 404)
    }
    await logMcpEvent({
      kind: 'revoke',
      userName: guard.user,
      ip: requestIp(request.headers),
      grantId,
      clientName: grant?.clientName ?? null,
    })
    return apiOk({ revokedTokens })
  })
}
