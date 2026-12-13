import { describe, expect, test, vi } from 'vitest'
import { captureWithinLimit } from './screenshot.js'

const blobOf = (size) => ({ size })

describe('captureWithinLimit', () => {
  test('PNG が上限に収まるなら PNG のまま返す', async () => {
    // Arrange
    const capture = vi.fn(async ({ format }) => format)
    const toBlob = async () => blobOf(100)

    // Act
    const result = await captureWithinLimit(capture, toBlob, 100)

    // Assert
    expect(result).toEqual({ kind: 'ok', blob: blobOf(100) })
    expect(capture).toHaveBeenCalledTimes(1)
    expect(capture).toHaveBeenCalledWith({ format: 'png' })
  })

  test('PNG が上限を超えたら JPEG で撮り直す', async () => {
    const capture = vi.fn(async ({ format }) => format)
    const toBlob = async (dataUrl) => blobOf(dataUrl === 'png' ? 101 : 40)

    const result = await captureWithinLimit(capture, toBlob, 100)

    expect(result).toEqual({ kind: 'ok', blob: blobOf(40) })
    expect(capture).toHaveBeenLastCalledWith({ format: 'jpeg', quality: 90 })
  })

  test('JPEG でも上限を超えるなら too-large を返す', async () => {
    const capture = vi.fn(async ({ format }) => format)
    const toBlob = async () => blobOf(101)

    const result = await captureWithinLimit(capture, toBlob, 100)

    expect(result).toEqual({ kind: 'too-large' })
    expect(capture).toHaveBeenCalledTimes(2)
  })

  test('撮れなかったときの例外はそのまま投げる', async () => {
    const capture = async () => {
      throw new Error('activeTab がありません')
    }

    await expect(captureWithinLimit(capture, async () => blobOf(1), 100)).rejects.toThrow(
      'activeTab がありません',
    )
  })
})
