import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import type * as Store from './store'
import type { PrismaClient } from '@/generated/prisma/client'

// MCP の接続の切断と、期限切れの見分け (docs/142) を実 DB で確かめる。
// 門は secret/store.test.ts と同じ (RUN_DB_TESTS=1 のときだけ)
const runDbTests = !!process.env.DATABASE_URL && process.env.RUN_DB_TESTS === '1'

const USER = 'mcp-store-test'

describe.skipIf(!runDbTests)('MCP の接続 (実 DB)', () => {
  let store: typeof Store
  let prisma: PrismaClient

  async function cleanUp(): Promise<void> {
    ;({ prisma } = await import('@/lib/db'))
    store = await import('./store')
    await prisma.oAuthToken.deleteMany({ where: { userName: USER } })
  }

  beforeEach(cleanUp)
  afterAll(cleanUp)

  const connect = () => store.issueTokens({ clientId: 'c', userName: USER, scope: 'calendar' })
  const rows = () => prisma.oAuthToken.count({ where: { userName: USER } })

  test.each(['one', 'all'])('更新と同時に切っても、新しいトークンは残らない (%s)', async (which) => {
    // 切る側を少しずつ遅らせて、更新の途中のいろいろな所に当てる
    for (let i = 0; i < 100; i += 1) {
      const tokens = await connect()

      await Promise.all([
        store.rotateRefreshToken(tokens.refreshToken, 'c'),
        new Promise((resolve) => setTimeout(resolve, i % 10)).then(() =>
          which === 'one' ? store.revokeGrant(USER, tokens.grantId) : store.revokeAllTokens(USER),
        ),
      ])

      expect(await rows()).toBe(0)
    }
  })

  test('使い終わったリフレッシュトークンをもう一度出すと、束を消して知らせる', async () => {
    const tokens = await connect()
    await store.rotateRefreshToken(tokens.refreshToken, 'c')
    const reused: string[] = []

    // 使った直後の再送は盗用と見ない (refreshPolicy.ts)。1 分後に出し直す
    const again = await store.rotateRefreshToken(tokens.refreshToken, 'c', new Date(Date.now() + 60_000), async (grant) => {
      reused.push(grant.grantId)
    })

    expect(again).toBeNull()
    expect(reused).toEqual([tokens.grantId])
    expect(await rows()).toBe(0)
  })

  test('期限切れのアクセストークンを見分ける', async () => {
    const { accessToken } = await connect()
    const later = new Date(Date.now() + 2 * 60 * 60 * 1000)

    expect(await store.isExpiredAccessToken(accessToken, later)).toBe(true)
    expect(await store.isExpiredAccessToken(accessToken)).toBe(false)
    expect(await store.isExpiredAccessToken('unknown', later)).toBe(false)
  })

  test('接続は束ごとに 1 件で並ぶ', async () => {
    const first = await connect()
    await store.rotateRefreshToken(first.refreshToken, 'c')
    await connect()

    const grants = await store.listGrants(USER)

    expect(grants).toHaveLength(2)
    expect(grants.map((g) => g.grantId)).toContain(first.grantId)
    expect(grants[0].clientName).toBe('不明')
  })
})
