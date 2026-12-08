import { describe, expect, test } from 'vitest'
import {
  DEFAULT_LIKED_FIRST,
  parseLikedFirst,
  readLikedFirstFrom,
  serializeLikedFirst,
} from './likedFirst'

// 「いいねを上に」の cookie (docs/136-いいね計画.md §2)

describe('parseLikedFirst', () => {
  test('既定は入', () => {
    expect(DEFAULT_LIKED_FIRST).toBe(true)
  })

  test('切の綴りだけを切と読む', () => {
    expect(parseLikedFirst('0')).toBe(false)
  })

  test.each([undefined, null, '', '1', 'false', 'off', 0])(
    '無い・知らない値 (%s) は既定に倒す',
    (value) => {
      expect(parseLikedFirst(value)).toBe(true)
    },
  )

  test('書いた値は読み戻せる', () => {
    expect(parseLikedFirst(serializeLikedFirst(false))).toBe(false)
    expect(parseLikedFirst(serializeLikedFirst(true))).toBe(true)
  })
})

describe('readLikedFirstFrom', () => {
  test('cookie の並びの中から拾う', () => {
    expect(readLikedFirstFrom('sort=title; likedFirst=0; viewMode=list')).toBe(false)
    expect(readLikedFirstFrom('likedFirst=1')).toBe(true)
  })

  test('cookie が無ければ既定', () => {
    expect(readLikedFirstFrom('')).toBe(true)
    expect(readLikedFirstFrom('sort=title')).toBe(true)
  })

  test('名前が後ろで一致するだけの cookie は読まない', () => {
    expect(readLikedFirstFrom('xlikedFirst=0')).toBe(true)
  })
})
