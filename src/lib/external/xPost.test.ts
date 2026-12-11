import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  cachedLookupXPost,
  clearXPostCache,
  lookupXPost,
  parseXPostMedia,
  parseXVideoSources,
  syndicationToken,
} from './xPost'

// docs/133-外部メディア表示計画.md §9。窓口の応答は 2026-12-08 の実物を縮めた物
const VIDEO_DETAIL = {
  type: 'video',
  media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg',
  video_info: {
    variants: [
      { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/ext_tw_video/1/pu/pl/a.m3u8' },
      { content_type: 'video/mp4', bitrate: 632000, url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/320x426/a.mp4' },
      { content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/720x960/c.mp4' },
      { content_type: 'video/mp4', bitrate: 950000, url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/480x640/b.mp4' },
    ],
  },
}

afterEach(() => {
  vi.unstubAllGlobals()
  clearXPostCache()
})

describe('syndicationToken', () => {
  test('X の埋め込みと同じ計算で、番号から決まる文字列になる', () => {
    const token = syndicationToken('2127885502342636018')
    expect(token).toMatch(/^[0-9a-z]+$/)
    expect(token).not.toContain('0')
    expect(syndicationToken('2127885502342636018')).toBe(token)
  })
})

describe('parseXPostMedia', () => {
  test('動画は mp4 のいちばん高いビットレートを選び、最初の 1 枚を添える', () => {
    expect(parseXPostMedia({ mediaDetails: [VIDEO_DETAIL] })).toEqual([
      {
        kind: 'video',
        url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/720x960/c.mp4',
        poster: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg',
      },
    ])
  })

  test('写真と動く GIF も拾い、投稿の中の順を保つ', () => {
    const media = parseXPostMedia({
      mediaDetails: [
        { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/p.jpg' },
        { ...VIDEO_DETAIL, type: 'animated_gif' },
      ],
    })
    expect(media.map((m) => m?.kind)).toEqual(['image', 'video'])
    expect(media[0]).toEqual({ kind: 'image', url: 'https://pbs.twimg.com/media/p.jpg', poster: null })
  })

  test('描けない項目は位置を保ったまま null にする (/video/2 の番号をずらさない)', () => {
    const media = parseXPostMedia({
      mediaDetails: [
        { type: 'video', video_info: { variants: [{ content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/a.m3u8' }] } },
        { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/p.jpg' },
      ],
    })
    expect(media[0]).toBeNull()
    expect(media[1]?.kind).toBe('image')
  })

  test('twimg 以外の URL・形の違う応答は捨てる', () => {
    expect(
      parseXPostMedia({
        mediaDetails: [
          { type: 'photo', media_url_https: 'https://evil.example/p.jpg' },
          {
            type: 'video',
            video_info: { variants: [{ content_type: 'video/mp4', url: 'https://evil.example/v.mp4' }] },
          },
          null,
          'x',
        ],
      }),
    ).toEqual([null, null, null, null])
    expect(parseXPostMedia(null)).toEqual([])
    expect(parseXPostMedia({ __typename: 'TweetTombstone' })).toEqual([])
  })
})

// Web 画像の投稿で動画を保存する (docs/137 §3-5)。大きすぎる画質を飛ばせるよう、
// mp4 の候補を高い順にすべて返す
describe('parseXVideoSources', () => {
  const PHOTO = { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/p.jpg' }

  test('n 番目 (1 から) の動画の mp4 を高い順に並べ、最初の 1 枚を添える', () => {
    expect(parseXVideoSources({ mediaDetails: [PHOTO, VIDEO_DETAIL] }, 2)).toEqual({
      variants: [
        'https://video.twimg.com/ext_tw_video/1/pu/vid/720x960/c.mp4',
        'https://video.twimg.com/ext_tw_video/1/pu/vid/480x640/b.mp4',
        'https://video.twimg.com/ext_tw_video/1/pu/vid/320x426/a.mp4',
      ],
      poster: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg',
    })
  })

  test('n 番目が動画でなければ、投稿の中の最初の動画を使う', () => {
    const sources = parseXVideoSources({ mediaDetails: [PHOTO, VIDEO_DETAIL] }, 1)
    expect(sources?.variants[0]).toBe('https://video.twimg.com/ext_tw_video/1/pu/vid/720x960/c.mp4')
  })

  test('動く GIF も動画として扱う', () => {
    const sources = parseXVideoSources({ mediaDetails: [{ ...VIDEO_DETAIL, type: 'animated_gif' }] }, 1)
    expect(sources?.variants).toHaveLength(3)
  })

  test('動画が無い・mp4 が無い・twimg 以外は null', () => {
    expect(parseXVideoSources({ mediaDetails: [PHOTO] }, 1)).toBeNull()
    expect(
      parseXVideoSources(
        { mediaDetails: [{ type: 'video', video_info: { variants: [{ content_type: 'video/mp4', url: 'https://evil.example/v.mp4' }] } }] },
        1,
      ),
    ).toBeNull()
    expect(parseXVideoSources(null, 1)).toBeNull()
  })

  test('ポスターが twimg でなければ null にする (動画は使う)', () => {
    const sources = parseXVideoSources(
      { mediaDetails: [{ ...VIDEO_DETAIL, media_url_https: 'https://evil.example/a.jpg' }] },
      1,
    )
    expect(sources?.poster).toBeNull()
    expect(sources?.variants).toHaveLength(3)
  })
})

describe('lookupXPost', () => {
  test('窓口へ番号と token を付けて引く', async () => {
    const fetchSpy = vi.fn(async () => Response.json({ mediaDetails: [VIDEO_DETAIL] }))
    vi.stubGlobal('fetch', fetchSpy)
    const result = await lookupXPost('123')
    expect(result?.media).toHaveLength(1)
    const url = new URL(String((fetchSpy.mock.calls[0] as unknown[])[0]))
    expect(url.origin).toBe('https://cdn.syndication.twimg.com')
    expect(url.searchParams.get('id')).toBe('123')
    expect(url.searchParams.get('token')).toBe(syndicationToken('123'))
    // 転送は追わない (転送先のホストを確かめていないため)
    expect((fetchSpy.mock.calls[0] as unknown[])[1]).toMatchObject({ redirect: 'error' })
  })

  test('消えた投稿 (404)・画像も動画も無い投稿は null', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
    expect(await lookupXPost('123')).toBeNull()
    vi.stubGlobal('fetch', async () => Response.json({ text: 'hello' }))
    expect(await lookupXPost('123')).toBeNull()
  })

  test('窓口の異常は投げる', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
    await expect(lookupXPost('123')).rejects.toThrow('503')
  })
})

describe('cachedLookupXPost', () => {
  test('1 時間は控えを返し、過ぎたら引き直す', async () => {
    let now = 0
    const lookup = vi.fn(async () => ({ media: [] }))
    await cachedLookupXPost('1', () => now, lookup)
    now = 59 * 60 * 1000
    await cachedLookupXPost('1', () => now, lookup)
    expect(lookup).toHaveBeenCalledTimes(1)
    now = 61 * 60 * 1000
    await cachedLookupXPost('1', () => now, lookup)
    expect(lookup).toHaveBeenCalledTimes(2)
  })

  test('「無い」は 5 分だけ控える', async () => {
    let now = 0
    const lookup = vi.fn(async () => null)
    await cachedLookupXPost('3', () => now, lookup)
    now = 4 * 60 * 1000
    await cachedLookupXPost('3', () => now, lookup)
    expect(lookup).toHaveBeenCalledTimes(1)
    now = 6 * 60 * 1000
    await cachedLookupXPost('3', () => now, lookup)
    expect(lookup).toHaveBeenCalledTimes(2)
  })

  test('投げた物は控えない', async () => {
    const failing = vi.fn(async () => {
      throw new Error('down')
    })
    await expect(cachedLookupXPost('2', Date.now, failing)).rejects.toThrow('down')
    const ok = vi.fn(async () => null)
    expect(await cachedLookupXPost('2', Date.now, ok)).toBeNull()
    expect(ok).toHaveBeenCalledTimes(1)
  })
})
