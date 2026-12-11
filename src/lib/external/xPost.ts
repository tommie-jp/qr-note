// X の投稿の番号から、画像・動画の実体の URL を引く (docs/133-外部メディア表示計画.md §9)。
//
// 引き先は X の埋め込み用の窓口 (cdn.syndication.twimg.com/tweet-result)。
// X 自身の埋め込み (platform.twitter.com) が使う物で、キーは要らない。
// **非公式**なので、X の都合で形が変わったり塞がれたりしうる。そのときは
// 閲覧が投稿へのリンクに戻るだけで、ノートは壊れない。
//
// サーバーから引くのは、窓口の CORS が platform.twitter.com にしか開いていないため
// (ブラウザからは読めない)。引き先のホストは固定で、URL に載るのは検算済みの数字
// だけなので、任意の URL を取りに行く踏み台 (SSRF) にはならない。
import { withSourceTimeout } from './sourceTimeout'
import type { XPostMedia } from './xPostUrl'

const SYNDICATION_URL = 'https://cdn.syndication.twimg.com/tweet-result'

// 窓口が要求する token。X の埋め込みのスクリプトと同じ計算 (番号から決まる)。
// 外れると 404 が返る
export function syndicationToken(id: string): string {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')
}

// 返してよい URL の頭。外から来た値なので、twimg 以外は捨てる
// (本文の閲覧で <video>・<img> にそのまま入る)
const VIDEO_URL_PREFIX = 'https://video.twimg.com/'
const IMAGE_URL_PREFIX = 'https://pbs.twimg.com/'

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

// 動画の候補のうち mp4 を、ビットレートの高い順に並べる。
// HLS (application/x-mpegURL) は iPhone 以外の <video> で再生できないので使わない
function mp4Variants(videoInfo: unknown): string[] {
  const variants = asRecord(videoInfo)?.variants
  if (!Array.isArray(variants)) {
    return []
  }
  const mp4s: { url: string; bitrate: number }[] = []
  for (const variant of variants.map(asRecord)) {
    const url = str(variant?.url)
    if (variant?.content_type !== 'video/mp4' || url === null || !url.startsWith(VIDEO_URL_PREFIX)) {
      continue
    }
    mp4s.push({ url, bitrate: typeof variant.bitrate === 'number' ? variant.bitrate : 0 })
  }
  return mp4s.sort((a, b) => b.bitrate - a.bitrate).map((mp4) => mp4.url)
}

function isVideoDetail(record: Record<string, unknown> | null): boolean {
  return record?.type === 'video' || record?.type === 'animated_gif'
}

function posterOf(record: Record<string, unknown> | null): string | null {
  const image = str(record?.media_url_https)
  return image !== null && image.startsWith(IMAGE_URL_PREFIX) ? image : null
}

// 窓口の mediaDetails の 1 項目を、閲覧が描ける形にする。描けない物は null
function toMedia(detail: unknown): XPostMedia | null {
  const record = asRecord(detail)
  const poster = posterOf(record)
  if (isVideoDetail(record)) {
    const url = mp4Variants(record?.video_info)[0]
    return url === undefined ? null : { kind: 'video', url, poster }
  }
  if (record?.type === 'photo' && poster !== null) {
    return { kind: 'image', url: poster, poster: null }
  }
  return null
}

// 窓口の応答 (JSON) から画像・動画の一覧を取り出す。並びは投稿の中の順。
// **描けない項目は捨てずに null で残す** — 閲覧は `/video/2` の 2 をこの配列の
// 位置として使うので、詰めると URL が指す物と違う画像・動画が出る
export function parseXPostMedia(json: unknown): (XPostMedia | null)[] {
  const details = asRecord(json)?.mediaDetails
  if (!Array.isArray(details)) {
    return []
  }
  return details.map(toMedia)
}

// 保存する動画の材料 (docs/137 §3-5)。mp4 は高い順 — 上限を超える画質を飛ばして
// 次を試せるようにする。閲覧 (toMedia) は最高の 1 本しか要らないので、別に持つ
export interface XVideoSources {
  readonly variants: readonly string[]
  readonly poster: string | null
}

// n 番目 (1 から。URL の /video/n) の動画。n 番目が動画でない (拡張が数え違えた・
// 写真を指している) ときは、投稿の中の最初の動画を使う
export function parseXVideoSources(json: unknown, index: number): XVideoSources | null {
  const details = asRecord(json)?.mediaDetails
  if (!Array.isArray(details)) {
    return null
  }
  const records = details.map(asRecord)
  const toSources = (record: Record<string, unknown> | null): XVideoSources | null => {
    const variants = isVideoDetail(record) ? mp4Variants(record?.video_info) : []
    return variants.length === 0 ? null : { variants, poster: posterOf(record) }
  }
  return toSources(records[index - 1] ?? null) ?? records.map(toSources).find((s) => s !== null) ?? null
}

// 窓口の応答 (JSON) を引く。消えた投稿 (404) は null、通信や応答の異常は投げる
async function fetchSyndication(id: string, signal?: AbortSignal): Promise<unknown> {
  const url = `${SYNDICATION_URL}?id=${id}&lang=ja&token=${syndicationToken(id)}`
  const response = await withSourceTimeout(signal, (timeoutSignal) =>
    fetch(url, { signal: timeoutSignal, redirect: 'error', headers: { accept: 'application/json' } }),
  )
  if (response.status === 404) {
    return null
  }
  if (!response.ok) {
    throw new Error(`X の窓口が ${response.status} を返した`)
  }
  return response.json()
}

// 保存する動画の材料を引く。控え (cachedLookupXPost) は通さない — 保存は 1 回きりで、
// 閲覧の控えには最高の 1 本しか残っていない
export async function lookupXVideoSources(
  id: string,
  index: number,
  signal?: AbortSignal,
): Promise<XVideoSources | null> {
  return parseXVideoSources(await fetchSyndication(id, signal), index)
}

// 投稿の画像・動画を引く。投稿が無い・消えた・画像も動画も無いときは null
// (エラーではない — 閲覧はリンクに戻る)。通信や応答の異常は投げる
export async function lookupXPost(
  id: string,
  signal?: AbortSignal,
): Promise<{ media: (XPostMedia | null)[] } | null> {
  const json = await fetchSyndication(id, signal)
  if (json === null) {
    return null
  }
  const media = parseXPostMedia(json)
  return media.some((item) => item !== null) ? { media } : null
}

// 引いた結果の控え。ノートを開くたびに X の窓口を叩かないため。
// 動画の URL は投稿が消えない限り変わらないので 1 時間持つ。「無い」(null) は
// 5 分だけ — 窓口の一時的な不調で 404 が返ったときに、1 時間リンクのまま残さない。
// 数を 200 件で打ち切るのは、メモリの少ない VPS で控えが育ち続けないため (古い順に捨てる)
const CACHE_TTL_MS = 60 * 60 * 1000
const CACHE_MISS_TTL_MS = 5 * 60 * 1000
const CACHE_MAX_ENTRIES = 200

type LookupResult = Awaited<ReturnType<typeof lookupXPost>>

const cache = new Map<string, { at: number; value: LookupResult }>()

// lookupXPost に控えを被せた物。失敗 (投げた物) は控えない — 一時的な不調を
// 1 時間引きずらないため
export async function cachedLookupXPost(
  id: string,
  now: () => number = Date.now,
  lookup: (id: string) => Promise<LookupResult> = lookupXPost,
): Promise<LookupResult> {
  const hit = cache.get(id)
  const ttl = hit?.value === null ? CACHE_MISS_TTL_MS : CACHE_TTL_MS
  if (hit !== undefined && now() - hit.at < ttl) {
    return hit.value
  }
  const value = await lookup(id)
  cache.delete(id)
  cache.set(id, { at: now(), value })
  if (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) {
      cache.delete(oldest)
    }
  }
  return value
}

// テスト用。控えを空にする
export function clearXPostCache(): void {
  cache.clear()
}
