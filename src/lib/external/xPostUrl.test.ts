import { describe, expect, test } from 'vitest'
import { isXPostId, xPostRef } from './xPostUrl'

// docs/133-外部メディア表示計画.md §9
describe('xPostRef', () => {
  test('投稿の URL から番号を取り出す。何番目かの指定が無ければ 1', () => {
    expect(xPostRef('https://x.com/Ayu_Saeki/status/2127885502342636018')).toEqual({
      id: '2127885502342636018',
      index: 1,
    })
    expect(
      xPostRef('https://x.com/Ayu_Saeki/status/2127885502342636018?a=gpTW-w&s=20'),
    ).toEqual({ id: '2127885502342636018', index: 1 })
  })

  test('/video/N・/photo/N で何番目かを指せる', () => {
    expect(xPostRef('https://x.com/a/status/123/video/1')).toEqual({ id: '123', index: 1 })
    expect(xPostRef('https://twitter.com/a/status/123/photo/3')).toEqual({ id: '123', index: 3 })
    expect(xPostRef('https://mobile.twitter.com/a/status/123/')).toEqual({ id: '123', index: 1 })
  })

  test('投稿でない URL・よそのホスト・http は null', () => {
    expect(xPostRef('https://x.com/Ayu_Saeki')).toBeNull()
    expect(xPostRef('https://x.com/a/status/abc')).toBeNull()
    expect(xPostRef('https://evil.example/x.com/a/status/123')).toBeNull()
    expect(xPostRef('https://x.com.evil.example/a/status/123')).toBeNull()
    expect(xPostRef('http://x.com/a/status/123')).toBeNull()
    expect(xPostRef('https://x.com/a/status/123/video/9')).toBeNull()
  })
})

describe('isXPostId', () => {
  test('数字だけを通す', () => {
    expect(isXPostId('2127885502342636018')).toBe(true)
    expect(isXPostId('12a')).toBe(false)
    expect(isXPostId('')).toBe(false)
    expect(isXPostId('1'.repeat(21))).toBe(false)
  })
})
