import { describe, expect, test } from 'vitest'
import { hasImageExtension, isExternalSrc, isInsecureSrc } from './externalSrc'
import { classifyImgSrc } from './imgSrcKind'

// docs/133-外部メディア表示計画.md §3
describe('isExternalSrc / isInsecureSrc', () => {
  test('https の絶対 URL だけを外部とみなす', () => {
    expect(isExternalSrc('https://example.com/a.png')).toBe(true)
    expect(isExternalSrc('HTTPS://EXAMPLE.COM/A.PNG')).toBe(true)
    expect(isExternalSrc('/api/images/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b.png')).toBe(false)
    expect(isExternalSrc('http://example.com/a.png')).toBe(false)
    expect(isExternalSrc('blob:https://example.com/1')).toBe(false)
  })

  test('http の URL は読めない外部 URL として別に判定する', () => {
    expect(isInsecureSrc('http://example.com/a.png')).toBe(true)
    expect(isInsecureSrc('https://example.com/a.png')).toBe(false)
    expect(isInsecureSrc('/api/images/x.png')).toBe(false)
  })
})

describe('classifyImgSrc の外部 URL', () => {
  test('外部の webm・m4v・ogv は動画にする', () => {
    expect(classifyImgSrc('https://example.com/clip.webm')).toEqual({ kind: 'video' })
    expect(classifyImgSrc('https://example.com/clip.m4v?x=1')).toEqual({ kind: 'video' })
    expect(classifyImgSrc('https://example.com/clip.ogv')).toEqual({ kind: 'video' })
  })

  test('自前の添付の webm は今までどおり音声', () => {
    expect(classifyImgSrc('/api/images/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b.webm')).toEqual({
      kind: 'audio',
    })
  })

  test('外部の mp4・mp3・拡張子なしは既存の振り分けに従う', () => {
    expect(classifyImgSrc('https://example.com/a.mp4')).toEqual({ kind: 'video' })
    expect(classifyImgSrc('https://example.com/a.mp3')).toEqual({ kind: 'audio' })
    expect(classifyImgSrc('https://cdn.example.com/photo?w=800')).toEqual({ kind: 'image' })
  })
})

describe('hasImageExtension', () => {
  test('画像の拡張子を持つ URL だけ true (クエリ・ハッシュは無視)', () => {
    expect(hasImageExtension('https://example.com/a.JPG?w=1')).toBe(true)
    expect(hasImageExtension('https://example.com/a.svg#x')).toBe(true)
    expect(hasImageExtension('https://cdn.example.com/photo?w=800')).toBe(false)
    expect(hasImageExtension('https://x.com/a/status/1/video/1')).toBe(false)
    expect(hasImageExtension('https://example.com/a.mp4')).toBe(false)
  })
})
