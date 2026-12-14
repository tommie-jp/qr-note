// OAuth のクライアントとトークンの読み書き (docs/138-MCP対応計画.md §3)。
//
// 生のトークンはクライアント (Claude) にしか無い。ここが扱うのは常に sha256 した
// ほうで、DB にも決してトークンそのものを渡さない (auth/sessionStore.ts と同じ)
import 'server-only'
import { randomUUID } from 'node:crypto'
import { prisma } from '../db'
import type { Prisma } from '@/generated/prisma/client'
import { createSessionToken, hashSessionToken } from '../auth/sessionToken'

export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000
// 登録を残す上限。Claude は接続をやり直すたびに登録し直すことがあるので、
// 古い順に掃く (使っている接続はトークンの行で生きている)
const MAX_CLIENTS = 20

export interface OAuthClientRecord {
  clientId: string
  clientName: string
  redirectUris: string[]
}

export async function registerClient(
  clientName: string,
  redirectUris: string[],
): Promise<OAuthClientRecord> {
  const clientId = createSessionToken()
  await prisma.oAuthClient.create({ data: { clientId, clientName, redirectUris } })
  try {
    const stale = await prisma.oAuthClient.findMany({
      orderBy: { createdAt: 'desc' },
      skip: MAX_CLIENTS,
      select: { clientId: true },
    })
    if (stale.length > 0) {
      await prisma.oAuthClient.deleteMany({ where: { clientId: { in: stale.map((c) => c.clientId) } } })
    }
  } catch (error) {
    // 掃除が失敗しても登録は成功させる (溜まるだけで害がない)
    console.error('古い OAuth クライアントの掃除に失敗しました', error)
  }
  return { clientId, clientName, redirectUris }
}

export async function findClient(clientId: string): Promise<OAuthClientRecord | null> {
  const row = await prisma.oAuthClient.findUnique({ where: { clientId } })
  return row === null
    ? null
    : { clientId: row.clientId, clientName: row.clientName, redirectUris: row.redirectUris }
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
// 消し、同じ束で新しい組を返す。当たらなければ null (invalid_grant)
export async function rotateRefreshToken(
  refreshToken: string,
  clientId: string,
  now: Date = new Date(),
): Promise<IssuedTokens | null> {
  const tokenHash = hashSessionToken(refreshToken)
  return prisma.$transaction(async (tx) => {
    const row = await tx.oAuthToken.findUnique({ where: { tokenHash } })
    if (row === null || row.kind !== 'refresh' || row.clientId !== clientId) {
      return null
    }
    // 消せた件数で「同時に 2 回使われた」を見分ける。先に消した側だけが進む
    const { count } = await tx.oAuthToken.deleteMany({ where: { tokenHash } })
    if (count === 0 || row.expiresAt <= now) {
      return null
    }
    const grant = { clientId: row.clientId, userName: row.userName, scope: row.scope }
    return writeTokenPair(tx, grant, row.grantId, now)
  })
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
