// MCP の URL に付ける秘密の鍵 (docs/138-MCP対応計画.md §2-1)。
//
// 何かから計算した値にはしない (推測と総当たりの手がかりになる)。乱数 256 ビット。
// 利用者の設定 (user_settings) に置き、設定の画面で URL として見せる
import { randomBytes } from 'node:crypto'

export const MCP_URL_KEY_SETTING = 'mcpUrlKey'
const KEY_BYTES = 32

export const newMcpUrlKey = (): string => randomBytes(KEY_BYTES).toString('hex')

// トークンの持ち主が URL の鍵の持ち主と同じときだけ通す。鍵を「誰かの鍵」ではなく
// 「その人の 2 枚目の守り」にする
export function onlyTokensOf<T extends { readonly userName: string }>(
  keyOwner: string | null,
  find: (token: string) => Promise<T | null>,
): (token: string) => Promise<T | null> {
  return async (token) => {
    const owner = await find(token)
    return owner !== null && owner.userName === keyOwner ? owner : null
  }
}
