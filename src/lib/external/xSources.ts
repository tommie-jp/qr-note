// X の投稿の画像・動画を引く取得先 3 つ (docs/133-外部メディア表示計画.md §13)。
//
// どれも非公式で、いつ形が変わったり止まったりしてもおかしくない。順番に使い、
// 使えない物を飛ばすのは xSourceRotation.ts の役目。ここは 1 つの取得先に照会して、
// 応答を共通の形 (XRawItem) に直すだけ。
//
// | 取得先      | 中身                                 |
// | fxtwitter   | 第三者 (FixTweet)。mp4 を画質ごとに返す |
// | vxtwitter   | 別の第三者 (BetterTwitFix)。mp4 は 1 本 |
// | syndication | X 自身の埋め込みの窓口。12-19 から 403  |
//
// どの取得先にも渡るのは投稿の番号だけ (ノートの中身・利用者の情報は送らない)。
// ホストは固定で、URL に載るのは検算済みの数字だけなので、任意の URL を取りに行く
// 踏み台 (SSRF) にはならない。
import { withSourceTimeout } from './sourceTimeout'

// 取得先ごとの時間の上限。3 つを順に試すので、書誌 (8 秒) より短くする
export const X_SOURCE_TIMEOUT_MS = 5000

// 返してよい URL の頭。外から来た値なので、twimg 以外は捨てる
// (本文の閲覧で <video>・<img> にそのまま入る)
const VIDEO_URL_PREFIX = 'https://video.twimg.com/'
const IMAGE_URL_PREFIX = 'https://pbs.twimg.com/'

// 投稿の中の画像・動画 1 つ。image は写真ならその URL、動画なら最初の 1 枚。
// mp4s は動画の候補を画質の高い順に (写真では空)
export interface XRawItem {
  readonly kind: 'photo' | 'video'
  readonly image: string | null
  readonly mp4s: readonly string[]
}

// 描けない項目は位置を保ったまま null — 閲覧は `/video/2` の 2 を配列の位置に使う (§9-3)
export type XRawPost = readonly (XRawItem | null)[]

export type XSourceName = 'fxtwitter' | 'vxtwitter' | 'syndication'

export interface XSource {
  readonly name: XSourceName
  // mp4 を 1 本しか返さない (動画の保存で後回しにする。§13-6)
  readonly singleVariant: boolean
  // 投稿が無い (404・番号違い) は null。通信や応答の異常は投げる
  fetch(id: string, signal?: AbortSignal): Promise<XRawPost | null>
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

// 項目を共通の形に直す。項目はあるのに 1 つも読めなければ、応答の形が変わったと
// みて投げる (「画像も動画も無い投稿」と取り違えて次の取得先に聞かずに終わらない)。
// 項目の並び自体が無いのは、文字だけの投稿でも起きるので投稿の答えとして扱う
function toPost(items: unknown, toItem: (value: unknown) => XRawItem | null): XRawPost {
  const list = asArray(items)
  const post = list.map(toItem)
  if (list.length > 0 && post.every((item) => item === null)) {
    throw new Error('X の窓口の応答の形が違う (画像・動画を 1 つも読めない)')
  }
  return post
}

function imageUrl(value: unknown): string | null {
  const url = str(value)
  return url !== null && url.startsWith(IMAGE_URL_PREFIX) ? url : null
}

function photo(url: unknown): XRawItem | null {
  const image = imageUrl(url)
  return image === null ? null : { kind: 'photo', image, mp4s: [] }
}

interface Mp4Candidate {
  readonly url: unknown
  readonly bitrate: unknown
}

// mp4 の候補から twimg の物だけを、ビットレートの高い順に並べる。無ければ null
function video(candidates: readonly Mp4Candidate[], poster: unknown): XRawItem | null {
  const mp4s = candidates
    .flatMap(({ url, bitrate }) => {
      const s = str(url)
      return s !== null && s.startsWith(VIDEO_URL_PREFIX) ? [{ url: s, rate: typeof bitrate === 'number' ? bitrate : 0 }] : []
    })
    .sort((a, b) => b.rate - a.rate)
    .map((c) => c.url)
  return mp4s.length === 0 ? null : { kind: 'video', image: imageUrl(poster), mp4s }
}

function isMp4Url(url: unknown): boolean {
  const s = str(url)
  return s !== null && URL.canParse(s) && new URL(s).pathname.endsWith('.mp4')
}

interface GetJsonOptions {
  readonly signal?: AbortSignal
  // この文言を含む HTML は「無い」として扱う (vxtwitter の消えた投稿。§13-2)
  readonly notFoundHtml?: string
}

// 応答 (JSON) を引く。404 と notFoundHtml の HTML は null、それ以外の異常は投げる
async function getJson(url: string, { signal, notFoundHtml }: GetJsonOptions): Promise<unknown> {
  const response = await withSourceTimeout(
    signal,
    (timeoutSignal) =>
      fetch(url, { signal: timeoutSignal, redirect: 'error', headers: { accept: 'application/json' } }),
    X_SOURCE_TIMEOUT_MS,
  )
  if (response.status === 404) {
    return null
  }
  if (!response.ok) {
    throw new Error(`X の窓口が ${response.status} を返した`)
  }
  // 変な番号には 200 で HTML のページが返る。形が変わった合図でもあるので投げる
  if (!(response.headers.get('content-type') ?? '').includes('json')) {
    if (notFoundHtml !== undefined && (await response.text()).includes(notFoundHtml)) {
      return null
    }
    throw new Error('X の窓口が JSON でない応答を返した')
  }
  return response.json()
}

// --- fxtwitter: tweet.media.all[] ---------------------------------------------

function fxItem(value: unknown): XRawItem | null {
  const r = asRecord(value)
  if (r?.type === 'video' || r?.type === 'gif') {
    const formats = asArray(r.formats).map(asRecord).filter((f) => f?.container === 'mp4')
    // 候補が無い (動く GIF に多い) ときは、本体の URL が mp4 ならそれを使う
    const candidates = formats.map((f) => ({ url: f?.url, bitrate: f?.bitrate }))
    const fallback = candidates.length === 0 && isMp4Url(r.url) ? [{ url: r.url, bitrate: 0 }] : []
    const item = video([...candidates, ...fallback], r.thumbnail_url)
    if (item !== null) {
      return item
    }
  }
  return r?.type === 'photo' || r?.type === 'gif' ? photo(r.url) : null
}

export const fxtwitter: XSource = {
  name: 'fxtwitter',
  singleVariant: false,
  async fetch(id, signal) {
    const tweet = asRecord(asRecord(await getJson(`https://api.fxtwitter.com/status/${id}`, { signal }))?.tweet)
    // 存在しない番号を渡すと、別の投稿を返すことがある (2026-12-20 に実測)
    if (tweet === null || tweet.id !== id) {
      return null
    }
    return toPost(asRecord(tweet.media)?.all, fxItem)
  },
}

// --- vxtwitter: media_extended[] -----------------------------------------------

function vxItem(value: unknown): XRawItem | null {
  const r = asRecord(value)
  if (r?.type === 'video' || r?.type === 'gif') {
    return isMp4Url(r.url) ? video([{ url: r.url, bitrate: 0 }], r.thumbnail_url) : null
  }
  return r?.type === 'image' ? photo(r.url) : null
}

export const vxtwitter: XSource = {
  name: 'vxtwitter',
  singleVariant: true,
  async fetch(id, signal) {
    const json = asRecord(
      await getJson(`https://api.vxtwitter.com/Twitter/status/${id}`, {
        signal,
        notFoundHtml: 'Failed to scan your link',
      }),
    )
    if (json === null || json.tweetID !== id) {
      return null
    }
    return toPost(json.media_extended, vxItem)
  },
}

// --- syndication: mediaDetails[] -----------------------------------------------

// 窓口が要求する token。X の埋め込みのスクリプトと同じ計算 (番号から決まる)。
// 外れると 404 が返る
export function syndicationToken(id: string): string {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')
}

function synItem(value: unknown): XRawItem | null {
  const r = asRecord(value)
  if (r?.type === 'video' || r?.type === 'animated_gif') {
    const variants = asArray(asRecord(r.video_info)?.variants)
      .map(asRecord)
      .filter((v) => v?.content_type === 'video/mp4')
      .map((v) => ({ url: v?.url, bitrate: v?.bitrate }))
    return video(variants, r.media_url_https)
  }
  return r?.type === 'photo' ? photo(r.media_url_https) : null
}

export const syndication: XSource = {
  name: 'syndication',
  singleVariant: false,
  async fetch(id, signal) {
    const url = `https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=ja&token=${syndicationToken(id)}`
    const json = asRecord(await getJson(url, { signal }))
    if (json === null || json.id_str !== id) {
      return null
    }
    return toPost(json.mediaDetails, synItem)
  },
}

// 順番に使う並び (§13-3)
export const X_SOURCES: readonly XSource[] = [fxtwitter, vxtwitter, syndication]
