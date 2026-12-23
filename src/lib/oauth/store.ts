// OAuth のクライアントとトークンの読み書き (docs/138-MCP対応計画.md §3)。
//
// 生のトークンはクライアント (Claude) にしか無い。ここが扱うのは常に sha256 した
// ほうで、DB にも決してトークンそのものを渡さない (auth/sessionStore.ts と同じ)
import 'server-only'
import { randomUUID } from 'node:crypto'
import { prisma } from '../db'
import type { Prisma } from '@/generated/prisma/client'
import { createSessionToken, hashSessionToken } from '../auth/sessionToken'
import { decideRefresh } from './refreshPolicy'

export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000
// 使われないまま残った登録を掃くまでの時間。Claude は接続をやり直すたびに登録し
// 直すことがあるので溜まる。**件数では押し出さない** — 新しい順に N 件だけ残すと、
// 誰かが登録口を N 回叩くだけで、同意の途中の正規の登録を消せる
// (auth/webauthnChallenge.ts が監査で直したのと同じ形)。トークンの行がある登録
// (使っている接続) は、古くても残す
export const UNUSED_CLIENT_TTL_MS = 24 * 60 * 60 * 1000

export interface OAuthClientRecord {
  clientId: string
  clientName: string
  redirectUris: string[]
  // 登録された時刻。同意の画面に出す (心当たりの無い申し込みに気づく手がかり)
  createdAt: Date
}

// 使われないまま UNUSED_CLIENT_TTL_MS 経った登録を消す
async function sweepUnusedClients(now: Date): Promise<void> {
  const inUse = await prisma.oAuthToken.findMany({ distinct: ['clientId'], select: { clientId: true } })
  await prisma.oAuthClient.deleteMany({
    where: {
      createdAt: { lt: new Date(now.getTime() - UNUSED_CLIENT_TTL_MS) },
      clientId: { notIn: inUse.map((token) => token.clientId) },
    },
  })
}

export async function registerClient(
  clientName: string,
  redirectUris: string[],
  now: Date = new Date(),
): Promise<OAuthClientRecord> {
  const clientId = createSessionToken()
  const row = await prisma.oAuthClient.create({ data: { clientId, clientName, redirectUris } })
  try {
    await sweepUnusedClients(now)
  } catch (error) {
    // 掃除が失敗しても登録は成功させる (溜まるだけで害がない)
    console.error('古い OAuth クライアントの掃除に失敗しました', error)
  }
  return { clientId, clientName, redirectUris, createdAt: row.createdAt }
}

export async function findClient(clientId: string): Promise<OAuthClientRecord | null> {
  const row = await prisma.oAuthClient.findUnique({ where: { clientId } })
  return row === null
    ? null
    : {
        clientId: row.clientId,
        clientName: row.clientName,
        redirectUris: row.redirectUris,
        createdAt: row.createdAt,
      }
}

export interface TokenGrant {
  clientId: string
  userName: string
  scope: string
}

export interface IssuedTokens {
  // 記録に使う (誰のどの接続か)。Claude には返さない
  grantId: string
  userName: string
  accessToken: string
  refreshToken: string
  expiresInSeconds: number
  scope: string
}

// 素の prisma でもトランザクションの中でも書けるように、表 1 つだけを受け取る
type TokenTable = Pick<Prisma.TransactionClient, 'oAuthToken'>

async function writeTokenPair(
  db: TokenTable,
  grant: TokenGrant,
  grantId: string,
  now: Date,
): Promise<IssuedTokens> {
  const accessToken = createSessionToken()
  const refreshToken = createSessionToken()
  await db.oAuthToken.createMany({
    data: [
      {
        tokenHash: hashSessionToken(accessToken),
        kind: 'access',
        grantId,
        ...grant,
        expiresAt: new Date(now.getTime() + ACCESS_TOKEN_TTL_MS),
      },
      {
        tokenHash: hashSessionToken(refreshToken),
        kind: 'refresh',
        grantId,
        ...grant,
        expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
      },
    ],
  })
  return {
    grantId,
    userName: grant.userName,
    accessToken,
    refreshToken,
    expiresInSeconds: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
    scope: grant.scope,
  }
}

// 認可コードを引き換えたときに呼ぶ。同意 1 回ぶんの束 (grantId) を新しく作る
export async function issueTokens(grant: TokenGrant, now: Date = new Date()): Promise<IssuedTokens> {
  try {
    await prisma.oAuthToken.deleteMany({ where: { expiresAt: { lte: now } } })
  } catch (error) {
    console.error('期限切れの OAuth トークンの掃除に失敗しました', error)
  }
  return writeTokenPair(prisma, grant, randomUUID(), now)
}

// リフレッシュトークンを入れ替える (Claude の公開クライアントには必須)。古いほうは
// 使い終わりの印 (usedAt) を付けて残し、同じ束で新しい組を返す。当たらなければ
// null (invalid_grant)。使い終わった物をもう一度出されたら、盗用と見て束ごと消す
// (判定は refreshPolicy.ts)
export interface ReusedGrant {
  userName: string
  grantId: string
}

// 同じ利用者のトークンの入れ替えと切断を 1 列に並べる (取引の終わりまで)。並べないと、
// 切る側の DELETE には入れ替えの途中で足される組が見えず、切った接続が生き残る
const lockTokens = (tx: Prisma.TransactionClient, userName: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`mcp-tokens:${userName}`}))`

export async function rotateRefreshToken(
  refreshToken: string,
  clientId: string,
  now: Date = new Date(),
  // 盗用と見て束を消したときに呼ぶ (記録する)
  onReuse?: (grant: ReusedGrant) => Promise<void>,
): Promise<IssuedTokens | null> {
  const tokenHash = hashSessionToken(refreshToken)
  let reused: ReusedGrant | null = null
  const issued = await prisma.$transaction(async (tx) => {
    const found = await tx.oAuthToken.findUnique({ where: { tokenHash }, select: { userName: true } })
    if (found === null) {
      return null
    }
    await lockTokens(tx, found.userName)
    // 待っている間に切られたかもしれないので、並んだ後で読み直す
    const row = await tx.oAuthToken.findUnique({ where: { tokenHash } })
    const decision = decideRefresh(row, clientId, now)
    if (row === null || decision === 'reject') {
      return null
    }
    if (decision === 'revoke') {
      const { count } = await tx.oAuthToken.deleteMany({ where: { grantId: row.grantId } })
      console.warn(
        `使い終わったリフレッシュトークンが再び使われたので、接続を失効させました (user=${row.userName}, ${count} 件)`,
      )
      reused = { userName: row.userName, grantId: row.grantId }
      return null
    }
    // 印を付けられた件数で「同時に 2 回使われた」を見分ける。先に付けた側だけが進む
    const { count } = await tx.oAuthToken.updateMany({
      where: { tokenHash, usedAt: null },
      data: { usedAt: now },
    })
    if (count === 0) {
      return null
    }
    const grant = { clientId: row.clientId, userName: row.userName, scope: row.scope }
    return writeTokenPair(tx, grant, row.grantId, now)
  })
  if (reused !== null) {
    await onReuse?.(reused)
  }
  return issued
}

// 利用者の接続 (トークン) を全部消す。設定の画面の「すべての接続を切る」
export async function revokeAllTokens(userName: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    await lockTokens(tx, userName)
    return (await tx.oAuthToken.deleteMany({ where: { userName } })).count
  })
}

export interface AccessTokenOwner {
  userName: string
  clientId: string
  scope: string
  // どの接続 (同意 1 回ぶん) か
  grantId: string
}

// MCP の口が Bearer を照合する。期限切れなら null
export async function findAccessToken(
  accessToken: string,
  now: Date = new Date(),
): Promise<AccessTokenOwner | null> {
  if (accessToken.length === 0) {
    return null
  }
  const row = await prisma.oAuthToken.findUnique({ where: { tokenHash: hashSessionToken(accessToken) } })
  if (row === null || row.kind !== 'access' || row.expiresAt <= now) {
    return null
  }
  return { userName: row.userName, clientId: row.clientId, scope: row.scope, grantId: row.grantId }
}

export interface Grant {
  grantId: string
  clientName: string
  scope: string
  connectedAt: Date
}

// いまの接続 (同意 1 回ぶんの束) の一覧。新しい順。生きているリフレッシュトークン
// (未使用・期限内) を持つ束が 1 つの接続
export async function listGrants(userName: string, now: Date = new Date()): Promise<Grant[]> {
  const live = await prisma.oAuthToken.findMany({
    where: { userName, kind: 'refresh', usedAt: null, expiresAt: { gt: now } },
    distinct: ['grantId'],
    select: { grantId: true, clientId: true, scope: true },
  })
  const [clients, firsts] = await Promise.all([
    prisma.oAuthClient.findMany({ where: { clientId: { in: live.map((t) => t.clientId) } } }),
    // 束の中でいちばん古い行。使い終わった行も期限まで残るので、30 日の間は接続した時刻
    prisma.oAuthToken.groupBy({
      by: ['grantId'],
      where: { grantId: { in: live.map((t) => t.grantId) } },
      _min: { createdAt: true },
    }),
  ])
  const names = new Map(clients.map((client) => [client.clientId, client.clientName]))
  const connected = new Map(firsts.map((row) => [row.grantId, row._min.createdAt ?? now]))
  return live
    .map((token) => ({
      grantId: token.grantId,
      clientName: names.get(token.clientId) ?? '不明',
      scope: token.scope,
      connectedAt: connected.get(token.grantId) ?? now,
    }))
    .sort((a, b) => b.connectedAt.getTime() - a.connectedAt.getTime())
}

// 接続 1 つを切る。消えたトークンの数を返す
export async function revokeGrant(userName: string, grantId: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    await lockTokens(tx, userName)
    return (await tx.oAuthToken.deleteMany({ where: { userName, grantId } })).count
  })
}

// 期限切れのアクセストークンか。更新の前に届くふつうの出来事なので、失敗として
// 記録しないために見分ける
export async function isExpiredAccessToken(accessToken: string, now: Date = new Date()): Promise<boolean> {
  const row = await prisma.oAuthToken.findUnique({
    where: { tokenHash: hashSessionToken(accessToken) },
    select: { kind: true, expiresAt: true },
  })
  return row !== null && row.kind === 'access' && row.expiresAt <= now
}
