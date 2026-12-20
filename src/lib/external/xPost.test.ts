import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  cachedLookupXPost,
  clearXPostCache,
  lookupXPost,
  lookupXVideoSources,
  parseXPostMedia,
  parseXVideoSources,
  resetXSourceRotation,
} from './xPost'
import type { XRawItem } from './xSources'

// docs/133-外部メディア表示計画.md §9・§13。取得先ごとの応答の読み方は xSources.test.ts
const MP4_HI = 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/720x960/c.mp4?tag=12'
const MP4_LO = 'https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/320x426/a.mp4?tag=12'
const POSTER = 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg'
const PHOTO = 'https://pbs.twimg.com/media/p.jpg?name=orig'
const VIDEO: XRawItem = { kind: 'video', image: POSTER, mp4s: [MP4_HI, MP4_LO] }
const PHOTO_ITEM: XRawItem = { kind: 'photo', image: PHOTO, mp4s: [] }

afterEach(() => {
  vi.unstubAllGlobals()
  clearXPostCache()
  resetXSourceRotation()
})

describe('parseXPostMedia', () => {
  test('動画は最高の mp4 と最初の 1 枚、写真は URL。並びと描けない項目 (null) を保つ', () => {
    expect(parseXPostMedia([VIDEO, null, PHOTO_ITEM])).toEqual([
      { kind: 'video', url: MP4_HI, poster: POSTER },
      null,
      { kind: 'image', url: PHOTO, poster: null },
    ])
  })
})

describe('parseXVideoSources', () => {
  test('n 番目 (1 から) の動画の mp4 を高い順に返す', () => {
    expect(parseXVideoSources([PHOTO_ITEM, VIDEO], 2)).toEqual({ variants: [MP4_HI, MP4_LO], poster: POSTER })
  })

  test('n 番目が動画でなければ、投稿の中の最初の動画を使う', () => {
    expect(parseXVideoSources([PHOTO_ITEM, VIDEO], 1)?.variants[0]).toBe(MP4_HI)
  })

  test('動画が無ければ null', () => {
    expect(parseXVideoSources([PHOTO_ITEM, null], 1)).toBeNull()
    expect(parseXVideoSources([], 1)).toBeNull()
  })
})

// 窓口のホストごとに応答を返す fetch
type Reply = () => Response
function stubHosts(replies: Record<string, Reply>): string[] {
  const hits: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    const host = new URL(url).host
    hits.push(host)
    const reply = replies[host]
    return reply === undefined ? new Response('', { status: 500 }) : reply()
  })
  return hits
}

const FX = 'api.fxtwitter.com'
const VX = 'api.vxtwitter.com'
const SYN = 'cdn.syndication.twimg.com'

const fxOk: Reply = () =>
  Response.json({ tweet: { id: '123', media: { all: [{ type: 'photo', url: PHOTO }] } } })
const vxOk: Reply = () => Response.json({ tweetID: '123', media_extended: [{ type: 'image', url: PHOTO }] })
const synOk: Reply = () => Response.json({ id_str: '123', mediaDetails: [{ type: 'photo', media_url_https: PHOTO }] })
const down: Reply = () => new Response('', { status: 503 })
const gone: Reply = () => Response.json({ code: 404 }, { status: 404 })

describe('lookupXPost', () => {
  test('照会のたびに取得先を順番に替える', async () => {
    const hits = stubHosts({ [FX]: fxOk, [VX]: vxOk, [SYN]: synOk })
    await lookupXPost('123')
    await lookupXPost('123')
    await lookupXPost('123')
    expect(hits).toEqual([FX, VX, SYN])
  })

  test('使えない取得先は飛ばして次で取る', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const hits = stubHosts({ [FX]: down, [VX]: vxOk, [SYN]: down })
    expect((await lookupXPost('123'))?.media).toEqual([{ kind: 'image', url: PHOTO, poster: null }])
    expect(hits).toEqual([FX, VX])
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('X の取得先 fxtwitter が使えませんでした'))
  })

  test('全部が「無い」・画像も動画も無い投稿は null', async () => {
    stubHosts({ [FX]: gone, [VX]: gone, [SYN]: gone })
    expect(await lookupXPost('123')).toBeNull()
    stubHosts({ [FX]: () => Response.json({ tweet: { id: '123' } }) })
    resetXSourceRotation()
    expect(await lookupXPost('123')).toBeNull()
  })

  test('全部が使えなければ投げる', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHosts({ [FX]: down, [VX]: down, [SYN]: down })
    await expect(lookupXPost('123')).rejects.toThrow('X のどの取得先からも取得できませんでした')
  })
})

// 取得先ごとの 5 秒を 3 つ順に待つと 15 秒になる。照会ぜんぶで 8 秒に揃える
test('照会ぜんぶの上限 (8 秒) で打ち切る', async () => {
  vi.useFakeTimers()
  try {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal(
      'fetch',
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
    )
    const pending = lookupXPost('123')
    const settled = expect(pending).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(8000)
    await settled
    // 1 つ目は 5 秒で時間切れ、2 つ目は 3 秒目で全体が切れる (失敗とは数えない)
    expect(console.warn).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})

describe('lookupXVideoSources', () => {
  const vxVideo: Reply = () =>
    Response.json({ tweetID: '123', media_extended: [{ type: 'video', url: MP4_HI, thumbnail_url: POSTER }] })
  const fxVideo: Reply = () =>
    Response.json({
      tweet: {
        id: '123',
        media: {
          all: [
            {
              type: 'video',
              thumbnail_url: POSTER,
              formats: [
                { container: 'mp4', bitrate: 1, url: MP4_LO },
                { container: 'mp4', bitrate: 2, url: MP4_HI },
              ],
            },
          ],
        },
      },
    })

  // 保存は大きすぎる画質を飛ばして次を試すので、mp4 が 1 本だけの vxtwitter は最後に回す
  test('mp4 を 1 本しか返さない vxtwitter は最後に回す', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const hits = stubHosts({ [FX]: fxVideo, [VX]: vxVideo, [SYN]: down })
    await lookupXPost('123') // 順番を vxtwitter の番へ進める (vx → syn → fx)
    hits.length = 0
    expect(await lookupXVideoSources('123', 1)).toEqual({ variants: [MP4_HI, MP4_LO], poster: POSTER })
    expect(hits).toEqual([SYN, FX])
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
