import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { secretContext, SecretLockedError } from './content'
import { importContentKey, sealSecret } from './envelope'
import { SECRET_TEXT_MIME } from './payload'
import { removeSecretContent } from './remove'
import { lockSecrets, unlockWith } from './session'

// 開いた内容の削除 (端末側)。差し替えるのは通信と控えで、封と開封は本物
const mocks = vi.hoisted(() => ({
  deleteSecret: vi.fn(),
  fetchAllSecretTexts: vi.fn(),
  fetchSecretTextBlobs: vi.fn(),
  forgetCachedUrl: vi.fn(),
  noteWritten: vi.fn(),
}))

vi.mock('./api', () => ({ deleteSecret: mocks.deleteSecret }))
vi.mock('./searchApi', () => ({
  fetchAllSecretTexts: mocks.fetchAllSecretTexts,
  fetchSecretTextBlobs: mocks.fetchSecretTextBlobs,
}))
vi.mock('../offline/cacheNames', () => ({ forgetCachedUrl: mocks.forgetCachedUrl }))
vi.mock('@/lib/client/invalidate', () => ({ noteWritten: mocks.noteWritten }))

const ITEM_ID = '00000000-0000-7000-8000-000000000001'
const NAME = '0123abcd-4567-89ab-cdef-0123456789ab'
const OTHER = 'fedcba98-7654-3210-fedc-ba9876543210'
const PHOTO = '11111111-2222-4333-8444-555555555555'
const SHARED = '66666666-7777-4888-8999-aaaaaaaaaaaa'
const ITEM = { itemId: ITEM_ID }

const ref = (name: string) => `![x](/api/secrets/${name})`
const RAW_KEY = new Uint8Array(32).fill(3)
const key = () => importContentKey(RAW_KEY)

async function otherSecret(text: string, name = OTHER): Promise<Uint8Array> {
  return sealSecret(await key(), new TextEncoder().encode(text), secretContext(name, SECRET_TEXT_MIME))
}

function listOthers(names: string[]): void {
  mocks.fetchAllSecretTexts.mockResolvedValue(names.map((name) => ({ name, bytes: 10 })))
}

beforeEach(async () => {
  vi.resetAllMocks()
  await unlockWith(RAW_KEY)
  mocks.deleteSecret.mockResolvedValue({ item: ITEM, deleted: [NAME], kept: false })
})

afterEach(() => {
  lockSecrets()
})

describe('removeSecretContent', () => {
  test('どこでも使われていなければ、本体と中の添付を頼んで消す', async () => {
    listOthers([NAME])

    const result = await removeSecretContent(ITEM_ID, NAME, [PHOTO])

    expect(result).toEqual({ kept: false })
    expect(mocks.deleteSecret).toHaveBeenCalledWith(NAME, { itemId: ITEM_ID, nested: [PHOTO], keep: false })
  })

  // 中身の行を本文へ貼ると、添付が単独の内容として出て「削除」が付く
  test('本体がほかの内容の中で使われていれば、残すように頼む', async () => {
    listOthers([OTHER])
    mocks.fetchSecretTextBlobs.mockResolvedValue(new Map([[OTHER, await otherSecret(ref(NAME))]]))

    await removeSecretContent(ITEM_ID, NAME, [PHOTO])

    expect(mocks.deleteSecret).toHaveBeenCalledWith(NAME, { itemId: ITEM_ID, nested: [], keep: true })
  })

  test('消えた分の控えを捨て、ノートを返ってきた版に差し替える', async () => {
    mocks.deleteSecret.mockResolvedValue({ item: ITEM, deleted: [NAME, PHOTO], kept: false })
    listOthers([NAME])

    await removeSecretContent(ITEM_ID, NAME, [PHOTO])

    expect(mocks.forgetCachedUrl.mock.calls).toEqual([
      [`/api/secrets/${NAME}`],
      [`/api/secrets/${PHOTO}`],
    ])
    expect(mocks.noteWritten).toHaveBeenCalledWith(ITEM_ID, ITEM)
  })

  // 「コピー」で別の内容に貼ると、同じ添付を 2 つの内容が指す
  test('他の内容が使っている添付は、消すよう頼まない', async () => {
    listOthers([NAME, OTHER])
    mocks.fetchSecretTextBlobs.mockResolvedValue(new Map([[OTHER, await otherSecret(ref(SHARED))]]))

    await removeSecretContent(ITEM_ID, NAME, [PHOTO, SHARED])

    expect(mocks.fetchSecretTextBlobs).toHaveBeenCalledWith([OTHER])
    expect(mocks.deleteSecret).toHaveBeenCalledWith(NAME, { itemId: ITEM_ID, nested: [PHOTO], keep: false })
  })

  // 中で参照する文章の内容は、他のノートが使っていれば残る。それが使う添付も残す
  test('中で参照する文章の内容が使う添付も、消すよう頼まない', async () => {
    listOthers([NAME, OTHER])
    mocks.fetchSecretTextBlobs.mockResolvedValue(new Map([[OTHER, await otherSecret(ref(SHARED))]]))

    await removeSecretContent(ITEM_ID, NAME, [OTHER, SHARED])

    expect(mocks.deleteSecret).toHaveBeenCalledWith(NAME, { itemId: ITEM_ID, nested: [OTHER], keep: false })
  })

  test('他の内容を取れなければ、何も消さない', async () => {
    mocks.fetchAllSecretTexts.mockRejectedValue(new Error('圏外'))

    await expect(removeSecretContent(ITEM_ID, NAME, [PHOTO])).rejects.toThrow('圏外')
    expect(mocks.deleteSecret).not.toHaveBeenCalled()
  })

  test('頼んだ内容が返ってこなければ、何も消さない', async () => {
    listOthers([OTHER])
    mocks.fetchSecretTextBlobs.mockResolvedValue(new Map())

    await expect(removeSecretContent(ITEM_ID, NAME, [PHOTO])).rejects.toThrow('確かめられませんでした')
    expect(mocks.deleteSecret).not.toHaveBeenCalled()
  })

  test('他の内容を復号化できなければ、何も消さない', async () => {
    listOthers([OTHER])
    mocks.fetchSecretTextBlobs.mockResolvedValue(new Map([[OTHER, new Uint8Array([1, 2, 3])]]))

    await expect(removeSecretContent(ITEM_ID, NAME, [PHOTO])).rejects.toThrow(
      'ほかの内容で使われていないか確かめられません',
    )
    expect(mocks.deleteSecret).not.toHaveBeenCalled()
  })

  test('施錠されていれば、何も消さない', async () => {
    lockSecrets()
    listOthers([OTHER])

    await expect(removeSecretContent(ITEM_ID, NAME, [PHOTO])).rejects.toThrow(SecretLockedError)
    expect(mocks.deleteSecret).not.toHaveBeenCalled()
  })

  test('他のノートが使っていて残ったときは、そう返す', async () => {
    listOthers([])
    mocks.deleteSecret.mockResolvedValue({ item: ITEM, deleted: [], kept: true })

    expect(await removeSecretContent(ITEM_ID, NAME, [])).toEqual({ kept: true })
  })
})
