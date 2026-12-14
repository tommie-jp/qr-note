// MCP の口の Bearer を読む (docs/138-MCP対応計画.md §3-6)。
//
// セッション Cookie は見ない。MCP の口を叩くのは Claude のサーバで、Cookie を
// 持っていない。逆に、ブラウザのセッションで MCP の口を叩けると、第三者のページ
// から予定を書き換えられる余地が生まれる (auth/crossSite.ts の心配と同じ)
import type { AccessTokenOwner } from './store'

export function readBearerToken(authorization: string | null): string | null {
  if (authorization === null) {
    return null
  }
  const match = /^Bearer\s+([A-Za-z0-9\-._~+/]+=*)\s*$/i.exec(authorization)
  return match === null ? null : match[1]
}

export async function authenticateBearer(
  authorization: string | null,
  findAccessToken: (token: string) => Promise<AccessTokenOwner | null>,
): Promise<AccessTokenOwner | null> {
  const token = readBearerToken(authorization)
  return token === null ? null : findAccessToken(token)
}
