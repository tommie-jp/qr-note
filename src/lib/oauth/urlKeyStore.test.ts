import { beforeEach, describe, expect, test, vi } from 'vitest'

const rows = new Map<string, string>()

vi.mock('server-only', () => ({}))
vi.mock('../db', () => ({
  prisma: {
    userSetting: {
      createMany: async ({ data }: { data: { userName: string; value: string }[] }) => {
        for (const row of data) {
          if (!rows.has(row.userName)) {
            rows.set(row.userName, row.value)
          }
        }
      },
    },
  },
}))
vi.mock('../prefs/userSettingStore', () => ({
  readUserSetting: async (userName: string) => rows.get(userName) ?? null,
  writeUserSetting: async (userName: string, _key: string, value: string) => {
    rows.set(userName, value)
  },
  findUserSettingOwner: vi.fn(async (_key: string, value: string) =>
    [...rows].find(([, stored]) => stored === value)?.[0] ?? null,
  ),
}))

const { mcpUrlKeyOf, mcpUrlKeyOwner, rotateMcpUrlKey } = await import('./urlKeyStore')
const { findUserSettingOwner } = await import('../prefs/userSettingStore')

beforeEach(() => {
  rows.clear()
  vi.mocked(findUserSettingOwner).mockClear()
})

describe('鍵の控え', () => {
  test('無ければ作り、次からは同じ鍵を返す', async () => {
    const key = await mcpUrlKeyOf('tommie')
    expect(key).toMatch(/^[0-9a-f]{64}$/)
    expect(await mcpUrlKeyOf('tommie')).toBe(key)
    expect(await mcpUrlKeyOwner(key)).toBe('tommie')
  })

  test('同時に作っても 1 つになる', async () => {
    const [first, second] = await Promise.all([mcpUrlKeyOf('tommie'), mcpUrlKeyOf('tommie')])
    expect(first).toBe(second)
  })

  test('壊れた値は作り直す', async () => {
    rows.set('tommie', 'short')
    expect(await mcpUrlKeyOf('tommie')).toMatch(/^[0-9a-f]{64}$/)
  })

  test('作り直すと、前の鍵は使えない', async () => {
    const old = await mcpUrlKeyOf('tommie')
    const next = await rotateMcpUrlKey('tommie')
    expect(next).not.toBe(old)
    expect(await mcpUrlKeyOwner(old)).toBeNull()
    expect(await mcpUrlKeyOwner(next)).toBe('tommie')
  })

  test('鍵の形でない物は DB を引かずに断る', async () => {
    expect(await mcpUrlKeyOwner('x')).toBeNull()
    expect(findUserSettingOwner).not.toHaveBeenCalled()
  })
})
