// X の投稿の番号から、画像・動画の実体の URL を引く (docs/133-外部メディア表示計画.md §9)。
//
// 引き先は fxtwitter (api.fxtwitter.com/status/<番号>)。X の投稿を SNS のカードに
// 展開する第三者の公開サービスで、キーは要らない。**非公式**なので、形が変わったり
// 止まったりしうる。そのときは閲覧が投稿へのリンクに戻るだけで、ノートは壊れない。
//
// 以前は X 自身の埋め込みの窓口 (cdn.syndication.twimg.com/tweet-result) を使って
// いたが、2026-12-19 頃からどの投稿にも 403 を返すようになった (§9-1)。
// fxtwitter には投稿の番号だけが渡る (ノートの中身・利用者の情報は送らない)。
//
// サーバーから引くのは、引き先のホストを固定して検算済みの数字だけを URL に載せる
// ため。任意の URL を取りに行く踏み台 (SSRF) にはならない。
import { withSourceTimeout } from './sourceTimeout'
import type { XPostMedia } from './xPostUrl'

const FXTWITTER_URL = 'https://api.fxtwitter.com/status/'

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

function isVideoUrl(url: string | null): url is string {
  return url !== null && url.startsWith(VIDEO_URL_PREFIX)
}

function isMp4Url(url: string | null): url is string {
  return isVideoUrl(url) && new URL(url).pathname.endsWith('.mp4')
}

// 動画の候補のうち mp4 を、ビットレートの高い順に並べる。
// HLS (m3u8) は iPhone 以外の <video> で再生できないので使わない。
// 候補が無い (動く GIF に多い) ときは、本体の URL が mp4 ならそれを使う
function mp4Variants(record: Record<string, unknown> | null): string[] {
  const formats = Array.isArray(record?.formats) ? record.formats : []
  const mp4s: { url: string; bitrate: number }[] = []
  for (const format of formats.map(asRecord)) {
    const url = str(format?.url)
    if (format?.container !== 'mp4' || !isVideoUrl(url)) {
      continue
    }
    mp4s.push({ url, bitrate: typeof format.bitrate === 'number' ? format.bitrate : 0 })
  }
  if (mp4s.length === 0) {
    const url = str(record?.url)
    return isMp4Url(url) ? [url] : []
  }
  return mp4s.sort((a, b) => b.bitrate - a.bitrate).map((mp4) => mp4.url)
}

function isVideoItem(record: Record<string, unknown> | null): boolean {
  return record?.type === 'video' || record?.type === 'gif'
}

function imageUrl(value: unknown): string | null {
  const image = str(value)
  return image !== null && image.startsWith(IMAGE_URL_PREFIX) ? image : null
}

// 応答の media.all の 1 項目を、閲覧が描ける形にする。描けない物は null
function toMedia(item: unknown): XPostMedia | null {
  const record = asRecord(item)
  if (isVideoItem(record)) {
    const url = mp4Variants(record)[0]
    if (url !== undefined) {
      return { kind: 'video', url, poster: imageUrl(record?.thumbnail_url) }
    }
  }
  const photo = record?.type === 'photo' || record?.type === 'gif' ? imageUrl(record.url) : null
  return photo === null ? null : { kind: 'image', url: photo, poster: null }
}

// 応答 (JSON) から投稿の media.all を取り出す。頼んだ番号と違う投稿は捨てる —
// 存在しない番号を渡すと、fxtwitter は別の投稿を返すことがある (2026-12-20 に実測)
function mediaItems(json: unknown, id: string): unknown[] {
  const tweet = asRecord(asRecord(json)?.tweet)
  if (tweet === null || tweet.id !== id) {
    return []
  }
  const all = asRecord(tweet.media)?.all
  return Array.isArray(all) ? all : []
}

// 応答 (JSON) から画像・動画の一覧を取り出す。並びは投稿の中の順。
// **描けない項目は捨てずに null で残す** — 閲覧は `/video/2` の 2 をこの配列の
// 位置として使うので、詰めると URL が指す物と違う画像・動画が出る
export function parseXPostMedia(json: unknown, id: string): (XPostMedia | null)[] {
  return mediaItems(json, id).map(toMedia)
}

// 保存する動画の材料 (docs/137 §3-5)。mp4 は高い順 — 上限を超える画質を飛ばして
// 次を試せるようにする。閲覧 (toMedia) は最高の 1 本しか要らないので、別に持つ
export interface XVideoSources {
  readonly variants: readonly string[]
  readonly poster: string | null
}

// n 番目 (1 から。URL の /video/n) の動画。n 番目が動画でない (拡張が数え違えた・
// 写真を指している) ときは、投稿の中の最初の動画を使う
export function parseXVideoSources(json: unknown, id: string, index: number): XVideoSources | null {
  const records = mediaItems(json, id).map(asRecord)
  const toSources = (record: Record<string, unknown> | null): XVideoSources | null => {
    const variants = isVideoItem(record) ? mp4Variants(record) : []
    return variants.length === 0 ? null : { variants, poster: imageUrl(record?.thumbnail_url) }
  }
  return toSources(records[index - 1] ?? null) ?? records.map(toSources).find((s) => s !== null) ?? null
}

// 応答 (JSON) を引く。消えた投稿 (404) は null、通信や応答の異常は投げる
async function fetchStatus(id: string, signal?: AbortSignal): Promise<unknown> {
  const response = await withSourceTimeout(signal, (timeoutSignal) =>
    fetch(`${FXTWITTER_URL}${id}`, {
      signal: timeoutSignal,
      redirect: 'error',
      headers: { accept: 'application/json' },
    }),
  )
  if (response.status === 404) {
    return null
  }
  if (!response.ok) {
    throw new Error(`X の窓口が ${response.status} を返した`)
  }
  // 変な番号には 200 で HTML のページが返る。形が変わった合図でもあるので投げる
  if (!(response.headers.get('content-type') ?? '').includes('json')) {
    throw new Error('X の窓口が JSON でない応答を返した')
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
  return parseXVideoSources(await fetchStatus(id, signal), id, index)
}

// 投稿の画像・動画を引く。投稿が無い・消えた・画像も動画も無いときは null
// (エラーではない — 閲覧はリンクに戻る)。通信や応答の異常は投げる
export async function lookupXPost(
  id: string,
  signal?: AbortSignal,
): Promise<{ media: (XPostMedia | null)[] } | null> {
  const json = await fetchStatus(id, signal)
  if (json === null) {
    return null
  }
  const media = parseXPostMedia(json, id)
  return media.some((item) => item !== null) ? { media } : null
}

// 引いた結果の控え。ノートを開くたびに窓口を叩かないため。
// 動画の URL は投稿が消えない限り変わらないので 1 時間持つ。「無い」(null) は
// 5 分だけ — 窓口の一時的な不調で 404 が返ったときに、1 時間リンクのまま残さない。
// 数を 200 件で打ち切るのは、メモリの少ない VPS で控えが育ち続けないため (古い順に捨てる)
const CACHE_TTL_MS = 60 * 60 * 1000
const CACHE_MISS_TTL_MS = 5 * 60 * 1000
const CACHE_MAX_ENTRIES = 200

type LookupResult = Awaited<ReturnType<typeof lookupXPost>>

const cache = new Map<string, { at: number; value: LookupResult }>()

function remember(id: string, at: number, value: LookupResult): void {
  cache.delete(id)
  cache.set(id, { at, value })
  if (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) {
      cache.delete(oldest)
    }
  }
}

// lookupXPost に控えを被せた物。失敗 (投げた物) は「無い」として 5 分控えてから
// 投げ直す — 最初の 1 回はログに残り、その後 5 分は黙ってリンクに戻る。窓口が
// 塞がれたとき、ノートを開くたびに外へ問い合わせてログを埋めないため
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
  try {
    const value = await lookup(id)
    remember(id, now(), value)
    return value
  } catch (error) {
    remember(id, now(), null)
    throw error
  }
}

// テスト用。控えを空にする
export function clearXPostCache(): void {
  cache.clear()
}
