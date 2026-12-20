// X の投稿の番号から、画像・動画の実体の URL を引く (docs/133-外部メディア表示計画.md §9・§13)。
//
// 取得先は 3 つ (fxtwitter・vxtwitter・syndication。xSources.ts)。照会のたびに順番に
// 1 つを使い、使えなければ次へ回す (xSourceRotation.ts)。どれも**非公式**なので、
// 全部が止まれば閲覧が投稿へのリンクに戻るだけで、ノートは壊れない。
//
// ここは共通の形 (XRawItem) から、閲覧の形 (XPostMedia) と保存の形 (XVideoSources) を
// 作り、閲覧の結果を控える。twimg 以外の URL は xSources.ts の段で捨ててある。
import { withSourceTimeout } from './sourceTimeout'
import { createRotation, tryInTurn } from './xSourceRotation'
import { X_SOURCES, type XRawItem, type XRawPost, type XSource } from './xSources'
import type { XPostMedia } from './xPostUrl'

function toMedia(item: XRawItem | null): XPostMedia | null {
  if (item === null) {
    return null
  }
  if (item.kind === 'video') {
    return { kind: 'video', url: item.mp4s[0], poster: item.image }
  }
  return item.image === null ? null : { kind: 'image', url: item.image, poster: null }
}

// 画像・動画の一覧。並びは投稿の中の順。
// **描けない項目は捨てずに null で残す** — 閲覧は `/video/2` の 2 をこの配列の
// 位置として使うので、詰めると URL が指す物と違う画像・動画が出る
export function parseXPostMedia(post: XRawPost): (XPostMedia | null)[] {
  return post.map(toMedia)
}

// 保存する動画の材料 (docs/137 §3-5)。mp4 は高い順 — 上限を超える画質を飛ばして
// 次を試せるようにする。閲覧 (toMedia) は最高の 1 本しか要らないので、別に持つ
export interface XVideoSources {
  readonly variants: readonly string[]
  readonly poster: string | null
}

function toSources(item: XRawItem | null | undefined): XVideoSources | null {
  return item?.kind === 'video' ? { variants: item.mp4s, poster: item.image } : null
}

// n 番目 (1 から。URL の /video/n) の動画。n 番目が動画でない (拡張が数え違えた・
// 写真を指している) ときは、投稿の中の最初の動画を使う
export function parseXVideoSources(post: XRawPost, index: number): XVideoSources | null {
  return toSources(post[index - 1]) ?? post.map(toSources).find((s) => s !== null) ?? null
}

// 1 回の照会ぜんぶの上限。取得先ごとの 5 秒を 3 つ順に待つと 15 秒になるので、
// 取得先が 1 つだった頃 (8 秒) に揃える。切れたら残りは試さず、失敗とも数えない
const X_LOOKUP_TIMEOUT_MS = 8000

let rotation = createRotation(X_SOURCES)

// テスト用。順番と外した状態を初めに戻す
export function resetXSourceRotation(): void {
  rotation = createRotation(X_SOURCES)
}

// 順番に試して投稿を引く。preferVariants は mp4 を 1 本しか返さない取得先を後回しにする
async function fetchPost(id: string, signal: AbortSignal | undefined, preferVariants: boolean): Promise<XRawPost | null> {
  const turned = rotation.order(Date.now())
  const candidates: readonly XSource[] = preferVariants
    ? [...turned.filter((s) => !s.singleVariant), ...turned.filter((s) => s.singleVariant)]
    : turned
  return withSourceTimeout(
    signal,
    (overall) =>
      tryInTurn(rotation, candidates, id, (source) => source.fetch(id, overall), { now: Date.now, signal: overall }),
    X_LOOKUP_TIMEOUT_MS,
  )
}

// 保存する動画の材料を引く。控え (cachedLookupXPost) は通さない — 保存は 1 回きりで、
// 閲覧の控えには最高の 1 本しか残っていない
export async function lookupXVideoSources(
  id: string,
  index: number,
  signal?: AbortSignal,
): Promise<XVideoSources | null> {
  const post = await fetchPost(id, signal, true)
  return post === null ? null : parseXVideoSources(post, index)
}

// 投稿の画像・動画を引く。投稿が無い・消えた・画像も動画も無いときは null
// (エラーではない — 閲覧はリンクに戻る)。全部の取得先が使えなければ投げる
export async function lookupXPost(
  id: string,
  signal?: AbortSignal,
): Promise<{ media: (XPostMedia | null)[] } | null> {
  const post = await fetchPost(id, signal, false)
  if (post === null) {
    return null
  }
  const media = parseXPostMedia(post)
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
