// Web 画像の投稿で受け取った物を保存し、本文に貼る物を返す (docs/137 §4・§3-5)。
//
//   file    … 拡張が取った画像か動画のバイト列。保存して /api/images/<name> を貼る
//   link    … X 以外の Web の動画の URL。保存せずそのまま貼る (docs/137 §3-6)
//   x-video … X の投稿の動画。save はサーバが mp4 を取って保存し、link は保存せず
//             投稿の URL を貼る (閲覧が X の動画として描く。docs/133 §9)
import 'server-only'
import { storeAttachment } from '@/lib/attachments/store'
import type { PhotoMetaSource } from '@/lib/attachments/photoMeta'
import { maxAttachmentBytes } from '@/lib/uploads/limits'
import { sniffVideoFormat } from '@/lib/uploads/sniff/video'
import type { ClipMedia, ClipXVideo } from './clipMemo'
import { fetchXVideo } from './xVideo'

export type ClipPayload =
  | { readonly kind: 'file'; readonly bytes: Uint8Array<ArrayBuffer>; readonly isVideo: boolean }
  | { readonly kind: 'link'; readonly url: string }
  | { readonly kind: 'x-video'; readonly video: ClipXVideo; readonly mode: 'save' | 'link' }

export type ClipMediaResult =
  | { readonly ok: true; readonly media: ClipMedia }
  | { readonly ok: false; readonly status: number; readonly reason: string }

function fail(status: number, reason: string): ClipMediaResult {
  return { ok: false, status, reason }
}

export async function storeClipMedia(
  payload: ClipPayload,
  photoMeta: PhotoMetaSource,
): Promise<ClipMediaResult> {
  if (payload.kind === 'file') {
    // 動画は storeAttachment が maxBytes より先に振り分け、動画の上限 (30MB) で見る
    const stored = await storeAttachment(payload.bytes, {
      fileName: null,
      maxBytes: maxAttachmentBytes(),
      photoMeta,
    })
    const alt = payload.isVideo ? 'video' : ''
    return stored.ok ? { ok: true, media: { url: stored.url, alt } } : fail(400, stored.reason)
  }
  if (payload.kind === 'link') {
    return { ok: true, media: { url: payload.url, alt: '' } }
  }
  if (payload.mode === 'link') {
    return { ok: true, media: { url: payload.video.url, alt: '' } }
  }
  return saveXVideo(payload.video, photoMeta)
}

async function saveXVideo(video: ClipXVideo, photoMeta: PhotoMetaSource): Promise<ClipMediaResult> {
  let fetched
  try {
    fetched = await fetchXVideo(video.id, video.index)
  } catch (error) {
    console.warn(`X の動画を取れませんでした (${video.id})`, error)
    return fail(502, 'X から動画を取得できませんでした (時間切れか通信の失敗)')
  }
  if (!fetched.ok) {
    return fail(502, fetched.reason)
  }
  // twimg から来た物でも中身で確かめる。動画でなければ storeAttachment は画像や
  // テキストとして受けてしまう
  if (sniffVideoFormat(fetched.video) === null) {
    return fail(502, 'X から届いた動画を読めませんでした')
  }
  // ポスター (X の最初の 1 枚) を一覧のサムネに使う。storeVideo が作り直す
  const stored = await storeAttachment(fetched.video, {
    fileName: null,
    videoThumb: fetched.poster,
    photoMeta,
  })
  return stored.ok ? { ok: true, media: { url: stored.url, alt: 'video' } } : fail(400, stored.reason)
}
