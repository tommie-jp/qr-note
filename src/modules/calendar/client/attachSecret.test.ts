import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Item } from '@/generated/prisma/client'
import { attachSecret, attachStateOf } from './attachSecret'

const mocks = vi.hoisted(() => ({
  putMemo: vi.fn(),
  noteWritten: vi.fn(),
  load: vi.fn(),
}))

vi.mock('./saveMemo', () => ({ putMemo: mocks.putMemo }))
vi.mock('@/lib/client/invalidate', () => ({ noteWritten: mocks.noteWritten }))
vi.mock('@/lib/client/noteStore', () => ({ noteCache: { load: mocks.load } }))

const ID = 'item-1'
const NAME = '0193f2c4-1111-7222-8333-944445555666'
const NOTATION = `![内容](/api/secrets/${NAME})`
const CONFLICT = { kind: 'error', message: '書き換えられています', reload: true }
// 保存の base はミリ秒の文字列 (lib/editor/saveBase の formatBase)
const baseOf = (at: string) => String(Date.parse(at))

const note = (memo: string, at = '2026-12-23T01:00:00.000Z') =>
  ({ itemId: ID, memo, updatedAt: new Date(at), deletedAt: null }) as unknown as Item

beforeEach(() => {
  vi.resetAllMocks()
})

describe('attachSecret', () => {
  test('saves the memo with the notation, based on the version on screen', async () => {
    mocks.putMemo.mockResolvedValue({ kind: 'saved' })

    const result = await attachSecret(ID, note('# a\n'), '内容', NAME)

    expect(result).toEqual({ kind: 'saved' })
    expect(mocks.putMemo).toHaveBeenCalledWith(ID, `# a\n\n${NOTATION}\n`, baseOf('2026-12-23T01:00:00.000Z'))
    expect(mocks.noteWritten).toHaveBeenCalledWith(ID, undefined)
  })

  test('on a conflict, reads the note again and appends to the latest memo', async () => {
    mocks.putMemo.mockResolvedValueOnce(CONFLICT).mockResolvedValueOnce({ kind: 'saved' })
    mocks.load.mockResolvedValue({ item: note('# a\n\n直した\n', '2026-12-23T02:00:00.000Z') })

    const result = await attachSecret(ID, note('# a\n'), '内容', NAME)

    expect(result).toEqual({ kind: 'saved' })
    expect(mocks.load).toHaveBeenCalledWith(ID, { force: true })
    expect(mocks.putMemo).toHaveBeenLastCalledWith(
      ID,
      `# a\n\n直した\n\n${NOTATION}\n`,
      baseOf('2026-12-23T02:00:00.000Z'),
    )
  })

  test('gives up after the second conflict', async () => {
    mocks.putMemo.mockResolvedValue(CONFLICT)
    mocks.load.mockResolvedValue({ item: note('# a\n') })

    const result = await attachSecret(ID, note('# a\n'), '内容', NAME)

    expect(result).toEqual(CONFLICT)
    expect(mocks.putMemo).toHaveBeenCalledTimes(2)
    expect(mocks.noteWritten).not.toHaveBeenCalled()
  })

  test('does not write again when the latest memo already has the fragment', async () => {
    mocks.putMemo.mockResolvedValue(CONFLICT)
    mocks.load.mockResolvedValue({ item: note(`# a\n\n${NOTATION}\n`) })

    const result = await attachSecret(ID, note('# a\n'), '内容', NAME)

    expect(result).toEqual({ kind: 'saved' })
    expect(mocks.putMemo).toHaveBeenCalledTimes(1)
    expect(mocks.noteWritten).toHaveBeenCalledWith(ID, undefined)
  })

  test('reports a failure that reading again cannot fix', async () => {
    const offline = { kind: 'error', message: '通信できませんでした' }
    mocks.putMemo.mockResolvedValue(offline)

    expect(await attachSecret(ID, note('# a\n'), '内容', NAME)).toEqual(offline)
    expect(mocks.load).not.toHaveBeenCalled()
  })

  test('reports a failure when the note cannot be read again', async () => {
    mocks.putMemo.mockResolvedValue(CONFLICT)
    mocks.load.mockRejectedValue(new Error('offline'))

    expect(await attachSecret(ID, note('# a\n'), '内容', NAME)).toEqual(CONFLICT)
  })

  test('does not recreate a note that is gone', async () => {
    mocks.putMemo.mockResolvedValue(CONFLICT)
    mocks.load.mockResolvedValue({ item: null })

    expect(await attachSecret(ID, note('# a\n'), '内容', NAME)).toEqual(CONFLICT)
    expect(mocks.putMemo).toHaveBeenCalledTimes(1)
  })
})

// フォームは閉じて作り直される。名前を失うと、書いた内容に辿れなくなる (docs/140 §4-2)
describe('attachStateOf', () => {
  test('keeps the name of a fragment that could not be attached, until a retry succeeds', async () => {
    mocks.putMemo.mockResolvedValueOnce({ kind: 'error', message: '通信できませんでした' })

    await attachSecret('item-kept', note('# a\n'), '内容', NAME)

    expect(attachStateOf('item-kept')).toEqual({
      kind: 'failed',
      pending: { name: NAME, label: '内容' },
      message: '通信できませんでした',
    })
    expect(attachStateOf('item-other')).toEqual({ kind: 'idle' })

    mocks.putMemo.mockResolvedValueOnce({ kind: 'saved' })
    await attachSecret('item-kept', note('# a\n'), '内容', NAME)

    expect(attachStateOf('item-kept')).toEqual({ kind: 'idle' })
  })
})
