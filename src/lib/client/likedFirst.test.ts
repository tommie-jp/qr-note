// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

// 「いいねを上に」の端末側 (docs/136-いいね計画.md §2)。保存の順と、失敗の戻しを固定する
const mocks = vi.hoisted(() => ({
  apiSend: vi.fn(),
  listOrderChanged: vi.fn(),
}))

vi.mock('client-only', () => ({}))
vi.mock('./api', () => ({ apiSend: mocks.apiSend }))
vi.mock('./invalidate', () => ({ listOrderChanged: mocks.listOrderChanged }))

vi.stubGlobal('document', { cookie: '' })

const { setLikedFirst } = await import('./likedFirst')

function deferred(): { promise: Promise<void>; resolve: () => void; reject: (e: Error) => void } {
  let resolve = () => {}
  let reject: (e: Error) => void = () => {}
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  mocks.apiSend.mockReset()
  mocks.listOrderChanged.mockReset()
})

describe('setLikedFirst', () => {
  test('保存できたら、一覧と前後の控えを古くする', async () => {
    mocks.apiSend.mockResolvedValue({ data: {} })

    await setLikedFirst(false)

    expect(mocks.apiSend).toHaveBeenCalledWith('PUT', '/api/settings/liked-first', { likedFirst: false })
    expect(mocks.listOrderChanged).toHaveBeenCalledTimes(1)
  })

  test('続けて押しても 1 本ずつ送る (先の保存が済むまで次を送らない)', async () => {
    // Arrange
    const first = deferred()
    mocks.apiSend.mockReturnValueOnce(first.promise).mockResolvedValue({ data: {} })

    // Act
    const a = setLikedFirst(true)
    const b = setLikedFirst(false)
    await Promise.resolve()

    // Assert: 2 本目は 1 本目の返事を待っている
    expect(mocks.apiSend).toHaveBeenCalledTimes(1)
    first.resolve()
    await Promise.all([a, b])
    expect(mocks.apiSend.mock.calls.map(([, , body]) => body)).toEqual([
      { likedFirst: true },
      { likedFirst: false },
    ])
  })

  test('保存に失敗したら投げ、控えは古くしない。次の保存は流れる', async () => {
    mocks.apiSend.mockRejectedValueOnce(new Error('通信できませんでした')).mockResolvedValue({ data: {} })

    await expect(setLikedFirst(false)).rejects.toThrow('通信できませんでした')
    expect(mocks.listOrderChanged).not.toHaveBeenCalled()

    await setLikedFirst(false)
    expect(mocks.listOrderChanged).toHaveBeenCalledTimes(1)
  })
})
