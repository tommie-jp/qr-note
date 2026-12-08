import { describe, expect, test } from 'vitest'
import { externalThumbs, hasRowThumb, xImageThumbUrl } from './externalThumbs'

// docs/133-外部メディア表示計画.md §10
describe('externalThumbs', () => {
  test('包んだ外部の画像・動画・X の投稿を出現順に拾う', () => {
    const memo = [
      '![](https://example.com/a.png)',
      '![](https://example.com/v.mp4)',
      '![](https://x.com/someone/status/123/video/1)',
      '![](https://cdn.example.com/photo?w=800)',
    ].join('\n')
    expect(externalThumbs(memo, 5)).toEqual([
      { url: 'https://example.com/a.png', media: 'image' },
      { url: 'https://example.com/v.mp4', media: 'video' },
      { url: 'https://x.com/someone/status/123/video/1', media: 'x' },
      { url: 'https://cdn.example.com/photo?w=800', media: 'image' },
    ])
  })

  test('素の URL・自前の添付・http・音声・PDF・コードの中は拾わない', () => {
    const memo = [
      'https://example.com/bare.png',
      '![](/api/images/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b.png)',
      '![](http://example.com/a.png)',
      '![](https://example.com/a.mp3)',
      '![](https://example.com/a.pdf)',
      '`![](https://example.com/code.png)`',
      '```',
      '![](https://example.com/fence.png)',
      '```',
    ].join('\n')
    expect(externalThumbs(memo, 5)).toEqual([])
  })

  test('重複を除き、max 件で打ち切る', () => {
    const memo = ['a', 'a', 'b', 'c'].map((n) => `![](https://example.com/${n}.png)`).join('\n')
    expect(externalThumbs(memo, 2).map((t) => t.url)).toEqual([
      'https://example.com/a.png',
      'https://example.com/b.png',
    ])
    expect(externalThumbs(memo, 0)).toEqual([])
  })
})

describe('xImageThumbUrl', () => {
  test('pbs.twimg.com の画像は 240px の縮小版にする', () => {
    expect(xImageThumbUrl('https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg')).toBe(
      'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a?format=jpg&name=240x240',
    )
    expect(xImageThumbUrl('https://pbs.twimg.com/media/B.PNG')).toBe(
      'https://pbs.twimg.com/media/B?format=png&name=240x240',
    )
  })

  test('形の違う URL は触らない', () => {
    expect(xImageThumbUrl('https://pbs.twimg.com/media/B?format=jpg&name=small')).toBe(
      'https://pbs.twimg.com/media/B?format=jpg&name=small',
    )
    expect(xImageThumbUrl('https://example.com/a.jpg')).toBe('https://example.com/a.jpg')
  })
})

describe('hasRowThumb', () => {
  test('外部の画像だけのノートも、行の顔が画像の帯になる', () => {
    expect(hasRowThumb('説明\n![](https://example.com/a.png)')).toBe(true)
  })

  test('http の画像・素の URL・画像の無い本文は帯にならない', () => {
    expect(hasRowThumb('![](http://example.com/a.png)')).toBe(false)
    expect(hasRowThumb('https://example.com/a.png')).toBe(false)
    expect(hasRowThumb('ただの文')).toBe(false)
  })
})
