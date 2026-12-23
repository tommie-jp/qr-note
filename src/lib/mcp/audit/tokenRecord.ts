// トークンの発行・更新を記録する (docs/142 §2)。tokenEndpoint.ts が受け取る
// 依存の形で、DB の口に記録を挟む
import 'server-only'
import { issueTokens, rotateRefreshToken, type IssuedTokens, type TokenGrant } from '../../oauth/store'
import { logMcpEvent, mergeMcpEvent, pruneMcpEvents } from './eventStore'
import type { McpEventKind } from './events'
import { clientNameOf } from './record'

async function logToken(kind: McpEventKind, tokens: IssuedTokens, clientId: string, ip: string): Promise<void> {
  await logMcpEvent({
    kind,
    userName: tokens.userName,
    grantId: tokens.grantId,
    clientName: await clientNameOf(clientId),
    ip,
  })
  // 使っている間は 1 時間に 1 回来るので、古い記録の掃除もここで
  await pruneMcpEvents()
}

export function tokenRecorders(ip: string) {
  return {
    issueTokens: async (grant: TokenGrant): Promise<IssuedTokens> => {
      const tokens = await issueTokens(grant)
      await logToken('token_issue', tokens, grant.clientId, ip)
      return tokens
    },
    rotateRefreshToken: async (token: string, clientId: string): Promise<IssuedTokens | null> => {
      const tokens = await rotateRefreshToken(token, clientId, new Date(), async (reused) => {
        await logMcpEvent({
          kind: 'token_reuse',
          userName: reused.userName,
          grantId: reused.grantId,
          clientName: await clientNameOf(clientId),
          ip,
          ok: false,
        })
      })
      if (tokens !== null) {
        await logToken('token_refresh', tokens, clientId, ip)
      }
      return tokens
    },
  }
}

export async function logTokenFailure(ip: string): Promise<void> {
  await mergeMcpEvent({ kind: 'token_fail', userName: '', ip, ok: false })
}
