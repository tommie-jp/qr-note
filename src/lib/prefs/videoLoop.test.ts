import { describe, expect, test } from 'vitest'
import {
  loadVideoLoopPref,
  parseVideoLoopPref,
  saveVideoLoopPref,
  VIDEO_LOOP_DEFAULT,
  VIDEO_LOOP_STORAGE_KEY,
} from './videoLoop'

// 読み書きの記録だけ取る最小の Storage (prefs/ocrOnInsert.test.ts と同じ流儀)
function fakeStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value)
    },
    items,
  }
}

describe('parseVideoLoopPref', () => {
  test('保存された ON / OFF を読む', () => {
    expect(parseVideoLoopPref('1')).toBe(true)
    expect(parseVideoLoopPref('0')).toBe(false)
  })

  test('未保存・知らない値は既定 (OFF) に倒す', () => {
    expect(VIDEO_LOOP_DEFAULT).toBe(false)
    expect(parseVideoLoopPref(null)).toBe(false)
    expect(parseVideoLoopPref('on')).toBe(false)
  })
})

describe('loadVideoLoopPref / saveVideoLoopPref', () => {
  test('ON を保存すると次に読んだとき ON', () => {
    // Arrange
    const storage = fakeStorage()

    // Act
    saveVideoLoopPref(storage, true)

    // Assert
    expect(storage.items.get(VIDEO_LOOP_STORAGE_KEY)).toBe('1')
    expect(loadVideoLoopPref(storage)).toBe(true)
  })

  test('Storage が無ければ既定 (OFF) を読み、保存は何もしない', () => {
    expect(loadVideoLoopPref(null)).toBe(false)
    expect(() => saveVideoLoopPref(null, true)).not.toThrow()
  })
})
