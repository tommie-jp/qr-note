import { afterEach, describe, expect, test, vi } from 'vitest'
import { MAX_VIDEO_BYTES, MAX_VIDEO_THUMB_BYTES } from '@/lib/uploads/limits'
import { fetchXVideo, posterFetchUrl } from './xVideo'

const HIGH = 'https://video.twimg.com/ext_tw_video/1/pu/vid/720x960/c.mp4?tag=12'
const LOW = 'https://video.twimg.com/ext_tw_video/1/pu/vid/320x426/a.mp4?tag=12'
const POSTER = 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/a.jpg'

function bytesResponse(size: number, { declare = true, status = 200 } = {}): Response {
  const headers = declare ? { 'content-length': String(size) } : undefined
  return new Response(new Uint8Array(size), { status, headers })
}

// 取得先ごとに応答を決める fetch の替え
function stubFetch(routes: Record<string, () => Response>) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = String(input)
    const route = routes[url]
    if (route === undefined) {
      throw new Error(`想定外の取得: ${url}`)
    }
    return route()
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const lookup = vi.fn()

afterEach(() => {
  vi.unstubAllGlobals()
  lookup.mockReset()
})

describe('posterFetchUrl', () => {
  test('一覧のサムネに足りる小さい版 (name=small) を取る', () => {
    expect(posterFetchUrl(POSTER)).toBe(`${POSTER}?name=small`)
    expect(posterFetchUrl(`${POSTER}?format=jpg&name=orig`)).toBe(`${POSTER}?format=jpg&name=small`)
  })
})

describe('fetchXVideo', () => {
  test('いちばん高い画質の mp4 とポスターを取る', async () => {
    lookup.mockResolvedValue({ variants: [HIGH, LOW], poster: POSTER })
    stubFetch({
      [HIGH]: () => bytesResponse(1000),
      [`${POSTER}?name=small`]: () => bytesResponse(50),
    })
    const result = await fetchXVideo('123', 2, lookup)
    expect(lookup).toHaveBeenCalledWith('123', 2)
    expect(result).toEqual({
      ok: true,
      video: new Uint8Array(1000),
      poster: new Uint8Array(50),
    })
  })

  test('転送 (3xx) は追わない (転送先のホストを確かめていないため)', async () => {
    lookup.mockResolvedValue({ variants: [HIGH], poster: POSTER })
    const fetchMock = stubFetch({
      [HIGH]: () => bytesResponse(1000),
      [`${POSTER}?name=small`]: () => bytesResponse(50),
    })
    await fetchXVideo('123', 1, lookup)
    for (const call of fetchMock.mock.calls) {
      expect((call as unknown[])[1]).toMatchObject({ redirect: 'error' })
    }
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  test('申告が上限を超える画質は読まずに飛ばし、次の画質を取る', async () => {
    lookup.mockResolvedValue({ variants: [HIGH, LOW], poster: null })
    const fetchMock = stubFetch({
      [HIGH]: () => bytesResponse(MAX_VIDEO_BYTES + 1),
      [LOW]: () => bytesResponse(2000),
    })
    const result = await fetchXVideo('123', 1, lookup)
    expect(result).toEqual({ ok: true, video: new Uint8Array(2000), poster: null })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  test('申告の無い応答も、読みながら上限で打ち切って次へ進む', async () => {
    lookup.mockResolvedValue({ variants: [HIGH, LOW], poster: null })
    stubFetch({
      [HIGH]: () => bytesResponse(MAX_VIDEO_BYTES + 1, { declare: false }),
      [LOW]: () => bytesResponse(10),
    })
    const result = await fetchXVideo('123', 1, lookup)
    expect(result.ok && result.video.byteLength).toBe(10)
  })

  test('どの画質も上限を超えれば、理由つきで断る', async () => {
    lookup.mockResolvedValue({ variants: [HIGH], poster: null })
    stubFetch({ [HIGH]: () => bytesResponse(MAX_VIDEO_BYTES + 1) })
    expect(await fetchXVideo('123', 1, lookup)).toEqual({
      ok: false,
      reason: '動画が大きすぎます (最大 30MB)',
    })
  })

  test('投稿が消えた・動画が無いときは理由つきで断る', async () => {
    lookup.mockResolvedValue(null)
    expect(await fetchXVideo('123', 1, lookup)).toEqual({
      ok: false,
      reason: 'X の投稿に動画が見つかりませんでした (消えたか、非公開の投稿です)',
    })
  })

  test('動画の取得が失敗 (4xx・5xx) したら理由つきで断る', async () => {
    lookup.mockResolvedValue({ variants: [HIGH], poster: null })
    stubFetch({ [HIGH]: () => bytesResponse(10, { status: 403 }) })
    expect(await fetchXVideo('123', 1, lookup)).toEqual({
      ok: false,
      reason: 'X から動画を取得できませんでした (HTTP 403)',
    })
  })

  test('ポスターは取れなくても動画は返す (大きすぎ・失敗・例外)', async () => {
    for (const poster of [
      () => bytesResponse(MAX_VIDEO_THUMB_BYTES + 1),
      () => bytesResponse(10, { status: 404 }),
      () => {
        throw new Error('network')
      },
    ]) {
      lookup.mockResolvedValue({ variants: [HIGH], poster: POSTER })
      stubFetch({ [HIGH]: () => bytesResponse(10), [`${POSTER}?name=small`]: poster })
      const result = await fetchXVideo('123', 1, lookup)
      expect(result).toEqual({ ok: true, video: new Uint8Array(10), poster: null })
    }
  })
})
