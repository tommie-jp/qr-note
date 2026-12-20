import { afterEach, describe, expect, test, vi } from 'vitest'
import { fxtwitter, syndication, syndicationToken, vxtwitter } from './xSources'

// docs/133-外部メディア表示計画.md §13-2。応答は 2026-12-20〜21 の実物を縮めた物
const MP4_HI = 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/720x960/c.mp4?tag=12'
const MP4_MID = 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/480x640/b.mp4?tag=12'
const MP4_LO = 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/320x426/a.mp4?tag=12'
const HLS = 'https://video.twimg.com/ext_tw_video/1/pu/pl/a.m3u8?tag=12'
const POSTER = 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg'
const PHOTO = 'https://pbs.twimg.com/media/p.jpg?name=orig'

const VIDEO = { kind: 'video', image: POSTER, mp4s: [MP4_HI, MP4_MID, MP4_LO] }

function stubJson(body: unknown, status = 200): ReturnType<typeof vi.fn> {
  const spy = vi.fn(async () => Response.json(body, { status }))
  vi.stubGlobal('fetch', spy)
  return spy
}

function stubHtml(body: string): void {
  vi.stubGlobal(
    'fetch',
    async () => new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }),
  )
}

function calledUrl(spy: ReturnType<typeof vi.fn>): string {
  return String((spy.mock.calls[0] as unknown[])[0])
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fxtwitter', () => {
  const fxVideo = {
    type: 'video',
    url: MP4_HI,
    thumbnail_url: POSTER,
    formats: [
      { container: 'm3u8', url: HLS },
      { container: 'mp4', bitrate: 632000, url: MP4_LO },
      { container: 'mp4', bitrate: 2176000, url: MP4_HI },
      { container: 'mp4', bitrate: 950000, url: MP4_MID },
    ],
  }
  const tweet = (all: unknown[], id = '123') => ({ code: 200, tweet: { id, media: { all } } })

  test('番号を付けて引き、転送は追わない', async () => {
    const spy = stubJson(tweet([]))
    await fxtwitter.fetch('123')
    expect(calledUrl(spy)).toBe('https://api.fxtwitter.com/status/123')
    expect((spy.mock.calls[0] as unknown[])[1]).toMatchObject({ redirect: 'error' })
  })

  test('動画は mp4 を高い順に、写真は URL をそのまま。並びを保つ', async () => {
    stubJson(tweet([{ type: 'photo', url: PHOTO }, fxVideo]))
    expect(await fxtwitter.fetch('123')).toEqual([{ kind: 'photo', image: PHOTO, mp4s: [] }, VIDEO])
  })

  test('mp4 の候補が無い動く GIF は、本体の URL が mp4 ならそれを使う', async () => {
    const gif = { type: 'gif', url: 'https://video.twimg.com/tweet_video/g.mp4', formats: [] }
    stubJson(tweet([gif]))
    expect(await fxtwitter.fetch('123')).toEqual([
      { kind: 'video', image: null, mp4s: ['https://video.twimg.com/tweet_video/g.mp4'] },
    ])
  })

  test('描けない項目・twimg 以外は位置を保ったまま null', async () => {
    stubJson(
      tweet([
        { type: 'video', url: HLS, formats: [{ container: 'm3u8', url: HLS }] },
        { type: 'photo', url: 'https://evil.example/p.jpg' },
        null,
        { type: 'photo', url: PHOTO },
      ]),
    )
    const items = await fxtwitter.fetch('123')
    expect(items?.slice(0, 3)).toEqual([null, null, null])
    expect(items?.[3]?.kind).toBe('photo')
  })

  // 存在しない番号を渡すと、fxtwitter は別の投稿を返すことがある (2026-12-20 に実測)
  test('頼んだ番号と違う投稿・投稿の無い応答・404 は「無い」(null)', async () => {
    stubJson(tweet([fxVideo], '999'))
    expect(await fxtwitter.fetch('123')).toBeNull()
    stubJson({ code: 404, message: 'NOT_FOUND' })
    expect(await fxtwitter.fetch('123')).toBeNull()
    stubJson({ code: 404 }, 404)
    expect(await fxtwitter.fetch('123')).toBeNull()
  })

  // 形が変わったのを「画像も動画も無い投稿」と取り違えると、次の取得先に聞かずに終わる
  test('項目はあるのに 1 つも読めなければ、形が変わったとみて投げる', async () => {
    stubJson(tweet([{ type: 'picture', src: PHOTO }, { kind: 'video' }]))
    await expect(fxtwitter.fetch('123')).rejects.toThrow('形が違う')
  })

  test('画像も動画も無い投稿は空の配列 (「無い」とは別)', async () => {
    stubJson({ code: 200, tweet: { id: '123', text: 'hello' } })
    expect(await fxtwitter.fetch('123')).toEqual([])
  })

  test('窓口の異常・JSON でない応答は投げる', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
    await expect(fxtwitter.fetch('123')).rejects.toThrow('503')
    stubHtml('<!DOCTYPE html>')
    await expect(fxtwitter.fetch('123')).rejects.toThrow('JSON')
  })
})

describe('vxtwitter', () => {
  const vx = (media: unknown[], id = '123') => ({ tweetID: id, media_extended: media })

  test('番号を付けて引く', async () => {
    const spy = stubJson(vx([]))
    await vxtwitter.fetch('123')
    expect(calledUrl(spy)).toBe('https://api.vxtwitter.com/Twitter/status/123')
  })

  test('写真 (image) と動画 (mp4 は 1 本だけ) を共通の形にする', async () => {
    stubJson(
      vx([
        { type: 'image', url: PHOTO, thumbnail_url: PHOTO },
        { type: 'video', url: MP4_HI, thumbnail_url: POSTER },
        { type: 'gif', url: 'https://video.twimg.com/tweet_video/g.mp4', thumbnail_url: POSTER },
        { type: 'video', url: HLS, thumbnail_url: POSTER },
      ]),
    )
    expect(await vxtwitter.fetch('123')).toEqual([
      { kind: 'photo', image: PHOTO, mp4s: [] },
      { kind: 'video', image: POSTER, mp4s: [MP4_HI] },
      { kind: 'video', image: POSTER, mp4s: ['https://video.twimg.com/tweet_video/g.mp4'] },
      null,
    ])
    expect(vxtwitter.singleVariant).toBe(true)
  })

  test('頼んだ番号と違う投稿は「無い」', async () => {
    stubJson(vx([{ type: 'image', url: PHOTO }], '999'))
    expect(await vxtwitter.fetch('123')).toBeNull()
  })

  // 消えた投稿にも 200 で HTML を返す (2026-12-21 に実測)。失敗と数えると外れてしまう
  test('「Failed to scan your link」の HTML は「無い」、それ以外の HTML は投げる', async () => {
    stubHtml('<meta content="Failed to scan your link! This may be due to ..." property="og:description" />')
    expect(await vxtwitter.fetch('123')).toBeNull()
    stubHtml('<!DOCTYPE html><title>maintenance</title>')
    await expect(vxtwitter.fetch('123')).rejects.toThrow('JSON')
  })
})

describe('syndication', () => {
  const syn = (details: unknown[], id = '123') => ({ id_str: id, mediaDetails: details })

  test('token 付きで引く', async () => {
    const spy = stubJson(syn([]))
    await syndication.fetch('123')
    expect(calledUrl(spy)).toBe(
      `https://cdn.syndication.twimg.com/tweet-result?id=123&lang=ja&token=${syndicationToken('123')}`,
    )
  })

  test('写真と動画 (variants の mp4 を高い順) を共通の形にする', async () => {
    stubJson(
      syn([
        { type: 'photo', media_url_https: PHOTO },
        {
          type: 'animated_gif',
          media_url_https: POSTER,
          video_info: {
            variants: [
              { content_type: 'application/x-mpegURL', url: HLS },
              { content_type: 'video/mp4', bitrate: 632000, url: MP4_LO },
              { content_type: 'video/mp4', bitrate: 2176000, url: MP4_HI },
              { content_type: 'video/mp4', bitrate: 950000, url: MP4_MID },
            ],
          },
        },
      ]),
    )
    expect(await syndication.fetch('123')).toEqual([{ kind: 'photo', image: PHOTO, mp4s: [] }, VIDEO])
  })

  test('403 は投げ、番号違いは「無い」', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ error: 'Forbidden.' }, { status: 403 }))
    await expect(syndication.fetch('123')).rejects.toThrow('403')
    stubJson(syn([{ type: 'photo', media_url_https: PHOTO }], '999'))
    expect(await syndication.fetch('123')).toBeNull()
  })

  test('token は X の埋め込みのスクリプトと同じ計算', () => {
    expect(syndicationToken('20')).toMatch(/^[0-9a-z]+$/)
    expect(syndicationToken('20')).toBe(syndicationToken('20'))
  })
})
