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
export async function rotateRefreshToken(
  refreshToken: string,
  clientId: string,
  now: Date = new Date(),
): Promise<IssuedTokens | null> {
  const tokenHash = hashSessionToken(refreshToken)
  return prisma.$transaction(async (tx) => {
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
}

// 利用者のいまの接続の数 (同意 1 回ぶんの束で数える)。設定の画面に出す。
// 生きているリフレッシュトークン (未使用・期限内) を持つ束が 1 つの接続
export async function countConnections(userName: string, now: Date = new Date()): Promise<number> {
  const grants = await prisma.oAuthToken.findMany({
    where: { userName, kind: 'refresh', usedAt: null, expiresAt: { gt: now } },
    distinct: ['grantId'],
    select: { grantId: true },
  })
  return grants.length
}

// 利用者の接続 (トークン) を全部消す。設定の画面の「すべての接続を切る」
export async function revokeAllTokens(userName: string): Promise<number> {
  const { count } = await prisma.oAuthToken.deleteMany({ where: { userName } })
  return count
}

export interface AccessTokenOwner {
  userName: string
  clientId: string
  scope: string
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
  return { userName: row.userName, clientId: row.clientId, scope: row.scope }
}
