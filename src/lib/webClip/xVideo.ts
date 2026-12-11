// Web 画像の投稿で、X の投稿の動画を保存するために取ってくる (docs/137 §3-5)。
//
// 取りに行くのはサーバ。拡張が送ってくるのは投稿の番号と何本目かだけで、URL では
// ない。引き先は X の固定のホスト (窓口・video.twimg.com・pbs.twimg.com) で、
// 窓口が返した URL も twimg 以外は external/xPost.ts が捨てている。任意の URL を
// 取りに行く踏み台 (SSRF) にはならない。
//
// 本文は上限を守りながら読む (route/boundedBody.ts)。申告 (Content-Length) が
// 上限を超える画質は読まずに飛ばし、次に低い画質を試す。
import 'server-only'
import { lookupXVideoSources, type XVideoSources } from '@/lib/external/xPost'
import { withSourceTimeout } from '@/lib/external/sourceTimeout'
import { readBodyBounded } from '@/lib/route/boundedBody'
import { MAX_VIDEO_BYTES, MAX_VIDEO_THUMB_BYTES, tooLargeMessage } from '@/lib/uploads/limits'

// 動画 1 本を読み切るまでの上限。30MB を細い回線で読んでも収まる長さ
const VIDEO_TIMEOUT_MS = 60_000
// ポスターはおまけなので短く切る (無くても動画は保存する)
const POSTER_TIMEOUT_MS = 8_000

export type XVideoFetch =
  | {
      readonly ok: true
      readonly video: Uint8Array<ArrayBuffer>
      // 一覧のサムネの元。取れなければ null (サムネ無しで保存する)
      readonly poster: Uint8Array<ArrayBuffer> | null
    }
  | { readonly ok: false; readonly reason: string }

type Lookup = (id: string, index: number) => Promise<XVideoSources | null>

type Download =
  | { readonly kind: 'ok'; readonly bytes: Uint8Array<ArrayBuffer> }
  | { readonly kind: 'too-large' }
  | { readonly kind: 'failed'; readonly status: number }

// ポスターは一覧のサムネ (384px) に使うだけなので、小さい版 (680px) を取る。
// 原寸は 200KB の上限 (MAX_VIDEO_THUMB_BYTES) を超えやすい
export function posterFetchUrl(poster: string): string {
  const url = new URL(poster)
  url.searchParams.set('name', 'small')
  return url.href
}

async function download(url: string, maxBytes: number, timeoutMs: number): Promise<Download> {
  return withSourceTimeout(
    undefined,
    async (signal) => {
      // 3xx は追わない。先頭一致で確かめたのは最初の URL だけで、転送先のホストは
      // 確かめていないため (追うと X 以外への踏み台になりうる)
      const response = await fetch(url, { signal, redirect: 'error' })
      if (!response.ok) {
        await response.body?.cancel().catch(() => {})
        return { kind: 'failed', status: response.status }
      }
      if (Number(response.headers.get('content-length') ?? 0) > maxBytes) {
        await response.body?.cancel().catch(() => {})
        return { kind: 'too-large' }
      }
      const bytes = await readBodyBounded(response, maxBytes)
      return bytes === null ? { kind: 'too-large' } : { kind: 'ok', bytes }
    },
    timeoutMs,
  )
}

async function downloadPoster(poster: string | null): Promise<Uint8Array<ArrayBuffer> | null> {
  if (poster === null) {
    return null
  }
  try {
    const result = await download(posterFetchUrl(poster), MAX_VIDEO_THUMB_BYTES, POSTER_TIMEOUT_MS)
    return result.kind === 'ok' ? result.bytes : null
  } catch (error) {
    console.warn('X の動画のポスターを取れませんでした (サムネ無しで保存する)', error)
    return null
  }
}

// 高い画質から順に試し、上限に収まる最初の 1 本を取る
async function downloadVideo(variants: readonly string[]): Promise<XVideoFetch> {
  for (const url of variants) {
    const result = await download(url, MAX_VIDEO_BYTES, VIDEO_TIMEOUT_MS)
    if (result.kind === 'ok') {
      return { ok: true, video: result.bytes, poster: null }
    }
    if (result.kind === 'failed') {
      return { ok: false, reason: `X から動画を取得できませんでした (HTTP ${result.status})` }
    }
  }
  return { ok: false, reason: tooLargeMessage(MAX_VIDEO_BYTES).replace('ファイル', '動画') }
}

// 投稿の番号 id の index 本目 (1 から) の動画を取る。通信の異常 (時間切れなど) は投げる
export async function fetchXVideo(
  id: string,
  index: number,
  lookup: Lookup = lookupXVideoSources,
): Promise<XVideoFetch> {
  const sources = await lookup(id, index)
  if (sources === null) {
    return { ok: false, reason: 'X の投稿に動画が見つかりませんでした (消えたか、非公開の投稿です)' }
  }
  const video = await downloadVideo(sources.variants)
  if (!video.ok) {
    return video
  }
  return { ...video, poster: await downloadPoster(sources.poster) }
}
