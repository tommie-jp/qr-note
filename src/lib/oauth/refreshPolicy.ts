// リフレッシュトークンを出されたときの判定 (docs/138-MCP対応計画.md §3-4)。
//
// リフレッシュトークンは使うたびに入れ替える。**使い終わった物は消さずに印
// (usedAt) を付けて残し**、もう一度出されたら「盗まれて、どちらかが先に使った」
// と見て同意 1 回ぶんの束 (grantId) ごと失効させる (RFC 9700 §4.14.2)。消して
// しまうと、盗んだ側が先に入れ替えたときに正規の Claude が invalid_grant に
// なるだけで、盗んだ側の組は 30 日生き続ける。
//
// DB に触らない純関数。store.ts の rotateRefreshToken がトランザクションの中で呼ぶ

export interface RefreshRow {
  kind: string
  clientId: string
  expiresAt: Date
  usedAt: Date | null
}

// 'rotate' … 新しい組に入れ替える
// 'reject' … invalid_grant を返すだけ
// 'revoke' … invalid_grant を返し、同じ束のトークンを全部消す
export type RefreshDecision = 'rotate' | 'reject' | 'revoke'

// 使った直後の再送は盗用と見なさない。応答が届かずに Claude が同じ物でやり直す
// ことがあり、それで束を失効させると利用者は同意からやり直しになる
export const REFRESH_REUSE_GRACE_MS = 30 * 1000

export function decideRefresh(
  row: RefreshRow | null,
  clientId: string,
  now: Date,
): RefreshDecision {
  // 持ち主でないクライアントが出した物では、束に手を付けない (他人の接続を
  // 失効させる口にしない)
  if (row === null || row.kind !== 'refresh' || row.clientId !== clientId) {
    return 'reject'
  }
  if (row.usedAt !== null) {
    return now.getTime() - row.usedAt.getTime() > REFRESH_REUSE_GRACE_MS ? 'revoke' : 'reject'
  }
  return row.expiresAt <= now ? 'reject' : 'rotate'
}
