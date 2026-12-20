import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  cachedLookupXPost,
  clearXPostCache,
  lookupXPost,
  parseXPostMedia,
  parseXVideoSources,
} from './xPost'

// docs/133-外部メディア表示計画.md §9。取得先は fxtwitter (api.fxtwitter.com)。
// 応答は 2026-12-20 の実物 (投稿 2131222580606464439) を縮めた物
const VIDEO_ITEM = {
  type: 'video',
  url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/720x960/c.mp4?tag=12',
  thumbnail_url: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg',
  formats: [
    { container: 'm3u8', url: 'https://video.twimg.com/ext_tw_video/1/pu/pl/a.m3u8?tag=12' },
    { container: 'mp4', bitrate: 632000, url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/320x426/a.mp4?tag=12' },
    { container: 'mp4', bitrate: 2176000, url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/720x960/c.mp4?tag=12' },
    { container: 'mp4', bitrate: 950000, url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/480x640/b.mp4?tag=12' },
  ],
}
const PHOTO_ITEM = { type: 'photo', url: 'https://pbs.twimg.com/media/p.jpg?name=orig' }

// fxtwitter の応答の形に包む
function status(all: unknown[], id = '123'): unknown {
  return { code: 200, message: 'OK', tweet: { id, media: { all } } }
}

afterEach(() => {
  vi.unstubAllGlobals()
  clearXPostCache()
})

describe('parseXPostMedia', () => {
  test('動画は mp4 のいちばん高いビットレートを選び、最初の 1 枚を添える', () => {
    expect(parseXPostMedia(status([VIDEO_ITEM]), '123')).toEqual([
      {
        kind: 'video',
        url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/720x960/c.mp4?tag=12',
        poster: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg',
      },
    ])
  })

  test('写真と動く GIF も拾い、投稿の中の順を保つ', () => {
    const media = parseXPostMedia(status([PHOTO_ITEM, { ...VIDEO_ITEM, type: 'gif' }]), '123')
    expect(media.map((m) => m?.kind)).toEqual(['image', 'video'])
    expect(media[0]).toEqual({ kind: 'image', url: 'https://pbs.twimg.com/media/p.jpg?name=orig', poster: null })
  })

  test('mp4 の候補が無い動く GIF は、本体の URL が mp4 ならそれを使う', () => {
    const gif = { type: 'gif', url: 'https://video.twimg.com/tweet_video/g.mp4', thumbnail_url: null, formats: [] }
    expect(parseXPostMedia(status([gif]), '123')).toEqual([
      { kind: 'video', url: 'https://video.twimg.com/tweet_video/g.mp4', poster: null },
    ])
  })

  test('描けない項目は位置を保ったまま null にする (/video/2 の番号をずらさない)', () => {
    const hlsOnly = { type: 'video', url: 'https://video.twimg.com/a.m3u8', formats: [VIDEO_ITEM.formats[0]] }
    const media = parseXPostMedia(status([hlsOnly, PHOTO_ITEM]), '123')
    expect(media[0]).toBeNull()
    expect(media[1]?.kind).toBe('image')
  })

  test('twimg 以外の URL・形の違う応答は捨てる', () => {
    expect(
      parseXPostMedia(
        status([
          { type: 'photo', url: 'https://evil.example/p.jpg' },
          { type: 'video', url: 'https://evil.example/v.mp4', formats: [{ container: 'mp4', url: 'https://evil.example/v.mp4' }] },
          null,
          'x',
        ]),
        '123',
      ),
    ).toEqual([null, null, null, null])
    expect(parseXPostMedia(null, '123')).toEqual([])
    expect(parseXPostMedia({ code: 404, message: 'NOT_FOUND' }, '123')).toEqual([])
  })

  // 存在しない番号を渡すと、fxtwitter は別の投稿を返すことがある (2026-12-20 に実測)
  test('頼んだ番号と違う投稿が返ったら、何も無いことにする', () => {
    expect(parseXPostMedia(status([VIDEO_ITEM], '999'), '123')).toEqual([])
  })
})

// Web 画像の投稿で動画を保存する (docs/137 §3-5)。大きすぎる画質を飛ばせるよう、
// mp4 の候補を高い順にすべて返す
describe('parseXVideoSources', () => {
  test('n 番目 (1 から) の動画の mp4 を高い順に並べ、最初の 1 枚を添える', () => {
    expect(parseXVideoSources(status([PHOTO_ITEM, VIDEO_ITEM]), '123', 2)).toEqual({
      variants: [
        'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/720x960/c.mp4?tag=12',
        'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/480x640/b.mp4?tag=12',
        'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/320x426/a.mp4?tag=12',
      ],
      poster: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg',
    })
  })

  test('n 番目が動画でなければ、投稿の中の最初の動画を使う', () => {
    const sources = parseXVideoSources(status([PHOTO_ITEM, VIDEO_ITEM]), '123', 1)
    expect(sources?.variants[0]).toBe('https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/720x960/c.mp4?tag=12')
  })

  test('動く GIF も動画として扱う', () => {
    const sources = parseXVideoSources(status([{ ...VIDEO_ITEM, type: 'gif' }]), '123', 1)
    expect(sources?.variants).toHaveLength(3)
  })

  test('動画が無い・mp4 が無い・twimg 以外・別の投稿は null', () => {
    expect(parseXVideoSources(status([PHOTO_ITEM]), '123', 1)).toBeNull()
    expect(
      parseXVideoSources(
        status([{ type: 'video', url: 'https://evil.example/v.mp4', formats: [{ container: 'mp4', url: 'https://evil.example/v.mp4' }] }]),
        '123',
        1,
      ),
    ).toBeNull()
    expect(parseXVideoSources(null, '123', 1)).toBeNull()
    expect(parseXVideoSources(status([VIDEO_ITEM], '999'), '123', 1)).toBeNull()
  })

  test('ポスターが twimg でなければ null にする (動画は使う)', () => {
    const sources = parseXVideoSources(
      status([{ ...VIDEO_ITEM, thumbnail_url: 'https://evil.example/a.jpg' }]),
      '123',
      1,
    )
    expect(sources?.poster).toBeNull()
    expect(sources?.variants).toHaveLength(3)
  })
})

describe('lookupXPost', () => {
  test('fxtwitter へ番号を付けて引く', async () => {
    const fetchSpy = vi.fn(async () => Response.json(status([VIDEO_ITEM])))
    vi.stubGlobal('fetch', fetchSpy)
    const result = await lookupXPost('123')
    expect(result?.media).toHaveLength(1)
    expect(String((fetchSpy.mock.calls[0] as unknown[])[0])).toBe('https://api.fxtwitter.com/status/123')
    // 転送は追わない (転送先のホストを確かめていないため)
    expect((fetchSpy.mock.calls[0] as unknown[])[1]).toMatchObject({ redirect: 'error' })
  })

  test('消えた投稿 (404)・画像も動画も無い投稿は null', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ code: 404, message: 'NOT_FOUND' }, { status: 404 }))
    expect(await lookupXPost('123')).toBeNull()
    vi.stubGlobal('fetch', async () => Response.json({ code: 200, tweet: { id: '123', text: 'hello' } }))
    expect(await lookupXPost('123')).toBeNull()
  })

  test('窓口の異常・JSON でない応答は投げる', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
    await expect(lookupXPost('123')).rejects.toThrow('503')
    vi.stubGlobal(
      'fetch',
      async () => new Response('<!DOCTYPE html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    )
    await expect(lookupXPost('123')).rejects.toThrow('JSON')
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

  // 窓口が塞がれたとき、ノートを開くたびに外へ問い合わせてログを埋めないため。
  // 最初の 1 回だけ投げ (ログに残る)、5 分は「無い」(リンクに戻る) を黙って返す
  test('投げた物は最初の 1 回だけ投げ、5 分は「無い」を返す', async () => {
    let now = 0
    const failing = vi.fn(async () => {
      throw new Error('down')
    })
    await expect(cachedLookupXPost('2', () => now, failing)).rejects.toThrow('down')
    now = 4 * 60 * 1000
    expect(await cachedLookupXPost('2', () => now, failing)).toBeNull()
    expect(failing).toHaveBeenCalledTimes(1)
    now = 6 * 60 * 1000
    const ok = vi.fn(async () => ({ media: [] }))
    expect(await cachedLookupXPost('2', () => now, ok)).toEqual({ media: [] })
    expect(ok).toHaveBeenCalledTimes(1)
  })
})
