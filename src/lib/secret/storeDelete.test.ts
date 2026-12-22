import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import type { deleteSecretContent as DeleteSecretContentFn } from './store'
import type { listAllSecretTextSizes as ListAllFn } from './textIndex'
import type { purgeItems as PurgeItemsFn } from '@/lib/items/trash'
import type { PrismaClient } from '@/generated/prisma/client'

// 暗号化した内容の削除 (docs/141) を実 DB で確かめる。どのノートも参照していない
// ときだけ消す、が要点。門は store.test.ts と同じ (RUN_DB_TESTS=1 のときだけ)
const runDbTests =
  !!process.env.DATABASE_URL && process.env.RUN_DB_TESTS === '1'

const OWN = '6a1f0c2e-7d3b-4e5a-9c8d-1f2e3d4c5b6a'
const NESTED = '6a1f0c2e-7d3b-4e5a-9c8d-1f2e3d4c5b6b'
const NAMES = [OWN, NESTED]
const ITEM = '0f0e0d0c-0b0a-7000-8000-00000000de01'
const OTHER_ITEM = '0f0e0d0c-0b0a-7000-8000-00000000de02'
const ITEMS = [ITEM, OTHER_ITEM]

const ref = (name: string) => `![内容](/api/secrets/${name})`

describe.skipIf(!runDbTests)('暗号化した内容の削除 (実 DB)', () => {
  let prisma: PrismaClient
  let deleteSecretContent: typeof DeleteSecretContentFn
  let purgeItems: typeof PurgeItemsFn
  let listAllSecretTextSizes: typeof ListAllFn

  async function cleanUp(): Promise<void> {
    ;({ prisma } = await import('@/lib/db'))
    ;({ deleteSecretContent } = await import('./store'))
    ;({ purgeItems } = await import('@/lib/items/trash'))
    ;({ listAllSecretTextSizes } = await import('./textIndex'))
    await prisma.item.deleteMany({ where: { itemId: { in: ITEMS } } })
    await prisma.secret.deleteMany({ where: { name: { in: NAMES } } })
  }

  async function seedSecrets(): Promise<void> {
    await prisma.secret.createMany({
      data: NAMES.map((name) => ({ name, mime: 'text/markdown', data: new Uint8Array([1]) })),
    })
  }

  async function seedItem(itemId: string, memo: string, trashed = false): Promise<void> {
    await prisma.item.create({ data: { itemId, memo, deletedAt: trashed ? new Date() : null } })
  }

  async function remaining(): Promise<string[]> {
    const rows = await prisma.secret.findMany({ where: { name: { in: NAMES } }, orderBy: { name: 'asc' } })
    return rows.map((row) => row.name)
  }

  beforeEach(async () => {
    await cleanUp()
    await seedSecrets()
  })
  afterAll(cleanUp)

  test('どのノートも参照していなければ、本体と中の添付を消す', async () => {
    const result = await deleteSecretContent(OWN, [NESTED])

    expect(result).toEqual({ deleted: [OWN, NESTED], kept: false })
    expect(await remaining()).toEqual([])
  })

  test('他のノートが本体を参照していれば、中の添付ごと残す', async () => {
    await seedItem(OTHER_ITEM, ref(OWN))

    const result = await deleteSecretContent(OWN, [NESTED])

    expect(result).toEqual({ deleted: [], kept: true })
    expect(await remaining()).toEqual(NAMES)
  })

  test('ゴミ箱のノートの参照でも残す (戻せるように)', async () => {
    await seedItem(OTHER_ITEM, ref(OWN), true)

    expect((await deleteSecretContent(OWN, [])).kept).toBe(true)
  })

  test('中の添付を本文が直に参照していれば、その添付は残す', async () => {
    await seedItem(OTHER_ITEM, ref(NESTED))

    const result = await deleteSecretContent(OWN, [NESTED])

    expect(result).toEqual({ deleted: [OWN], kept: false })
    expect(await remaining()).toEqual([NESTED])
  })

  test('もう無い名前なら何も消さない (中の添付も残す)', async () => {
    await prisma.secret.delete({ where: { name: OWN } })

    const result = await deleteSecretContent(OWN, [NESTED])

    expect(result).toEqual({ deleted: [], kept: false })
    expect(await remaining()).toEqual([NESTED])
  })

  test('確かめ用の一覧は、ゴミ箱だけが使う内容も参照の無い内容も含む', async () => {
    await seedItem(ITEM, ref(OWN), true)

    const names = (await listAllSecretTextSizes()).map((text) => text.name)

    expect(names).toEqual(expect.arrayContaining(NAMES))
  })

  test('ゴミ箱から完全に削除すると、参照の無くなった内容も消える', async () => {
    await seedItem(ITEM, `${ref(OWN)}\n${ref(NESTED)}`, true)
    await seedItem(OTHER_ITEM, ref(NESTED))

    expect(await purgeItems([ITEM])).toEqual([ITEM])
    expect(await remaining()).toEqual([NESTED])
  })
})
