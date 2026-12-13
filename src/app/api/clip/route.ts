import type { NextResponse } from 'next/server'
import { runCommand } from '@/lib/api/runCommand'
import { clipExtensionOriginEnv } from '@/lib/appEnv'
import { saveNote } from '@/lib/commands/noteCommands'
import { newItemId } from '@/lib/items/itemId'
import { loadPhotoMetaMode } from '@/lib/prefs/photoMetaStore'
import { guardRequest } from '@/lib/route/guard'
import { type Parsed, parseFormBody } from '@/lib/route/parse'
import { apiFail, apiOk } from '@/lib/route/respond'
import {
  maxAttachmentBytes,
  megabytesLabel,
  maxUploadBytes,
  MULTIPART_OVERHEAD_BYTES,
  tooLargeMessage,
} from '@/lib/uploads/limits'
import { checkUploadRequest } from '@/lib/uploads/request'
import { sniffImageFormat } from '@/lib/uploads/sniff/image'
import { sniffVideoFormat } from '@/lib/uploads/sniff/video'
import {
  buildClipMemo,
  cleanClipMediaUrl,
  cleanClipSource,
  cleanClipTitle,
  parseClipXVideo,
} from '@/lib/webClip/clipMemo'
import { type ClipPayload, storeClipMedia } from '@/lib/webClip/clipMedia'

// Web 画像の投稿 (docs/137)。ブラウザ拡張の右クリック「この画像を QR-Note へ投稿する」から
// 画像 1 枚か動画 1 本を受け取り、それを貼ったノートを 1 件作る。
//
//   画像・Web の動画 … file にバイト列 (GIF・mp4・webm なども)。保存して貼る
//   Web の動画の URL … videoUrl。保存せず URL を貼る (§3-6)
//   X の動画 … xVideo に投稿の URL、videoMode に save (mp4 を取って保存) か
//              link (保存せず投稿の URL を貼る)。動画の本体はサーバが X から取る
//              (§3-5。拡張は blob: の動画を読めない)
//
// 画像とノートを 1 回の要求で作る。2 回に分けると、画像だけ上がってノートが無い
// 半端な状態が拡張の側に残る (§2)。
//
// 守り (§5):
//   - guardRequest … デモ・ログイン・クロスサイト。拡張の要求は Sec-Fetch-Site が
//     none で来るので (§7-1 で実測)、共通の門番をそのまま通れる
//   - Origin の名指し … CLIP_EXTENSION_ORIGIN と完全一致だけを通す。自分のページも
//     curl も通さない。未設定なら口ごと閉じる
export async function POST(request: Request): Promise<NextResponse> {
  // デモは閉じる。共有アカウントに他人のページの画像を溜める理由がない
  const guard = await guardRequest(request, { demo: 'deny' })
  if (!guard.ok) {
    return guard.response
  }
  // 拡張から送られてくる最大の物は Web の動画 (30MB)。画像の上限 (10MB) は
  // 中身を見てから readFile で掛ける
  const rejection = checkClipRequest(request, maxUploadBytes())
  if (rejection) {
    return rejection
  }
  const clip = await readClip(request)
  if (!clip.ok) {
    return clip.response
  }
  // 撮影情報 (docs/113) は画面から上げるときと同じく利用者の設定に従う
  const stored = await storeClipMedia(clip.value.payload, () => loadPhotoMetaMode(guard.user))
  if (!stored.ok) {
    return apiFail(stored.reason, stored.status)
  }
  return createClipNote(
    buildClipMemo({ title: clip.value.title, source: clip.value.source, media: stored.media }),
  )
}

// 本文を読む前に断れるもの: 口が有効か・Origin・Content-Length
function checkClipRequest(request: Request, maxBytes: number): NextResponse | null {
  const allowedOrigin = clipExtensionOriginEnv()
  if (allowedOrigin === undefined) {
    return apiFail('Web 画像の投稿は有効になっていません', 403)
  }
  const rejection = checkUploadRequest(request, maxBytes + MULTIPART_OVERHEAD_BYTES, {
    allowedOrigin,
  })
  return rejection ? apiFail(rejection.error, rejection.status) : null
}

interface ClipBody {
  readonly payload: ClipPayload
  // cleanClipTitle / cleanClipSource を通した値
  readonly title: string | null
  readonly source: string | null
}

function badRequest<T>(message: string): Parsed<T> {
  return { ok: false, response: apiFail(message, 400) }
}

async function readClip(request: Request): Promise<Parsed<ClipBody>> {
  const form = await parseFormBody(request, {
    log: 'Web 画像の投稿の multipart 解析に失敗しました:',
    message:
      '投稿に失敗しました (本文が最後まで届きませんでした)。' +
      `大きすぎる可能性があります (画像は ${megabytesLabel(maxAttachmentBytes())}・` +
      `動画は ${megabytesLabel(maxUploadBytes())} まで)`,
  })
  if (!form.ok) {
    return form
  }
  const payload = await readPayload(form.value)
  if (!payload.ok) {
    return payload
  }
  return {
    ok: true,
    value: {
      payload: payload.value,
      title: cleanClipTitle(form.value.get('title')),
      source: cleanClipSource(form.value.get('source')),
    },
  }
}

const VIDEO_MODES = new Set(['save', 'link'])

function readXVideo(form: FormData): Parsed<ClipPayload> {
  const video = parseClipXVideo(form.get('xVideo'))
  if (video === null) {
    return badRequest('X の投稿の URL ではありません')
  }
  const mode = form.get('videoMode')
  if (typeof mode !== 'string' || !VIDEO_MODES.has(mode)) {
    return badRequest('videoMode は save か link です')
  }
  return { ok: true, value: { kind: 'x-video', video, mode: mode as 'save' | 'link' } }
}

//   xVideo   … X の投稿の動画 (§3-5)
//   videoUrl … X 以外の Web の動画を URL だけで (§3-6)
//   file     … 拡張が取った画像か動画
function readPayload(form: FormData): Promise<Parsed<ClipPayload>> | Parsed<ClipPayload> {
  if (form.has('xVideo')) {
    return readXVideo(form)
  }
  if (form.has('videoUrl')) {
    return readVideoLink(form)
  }
  return readFile(form)
}

function readVideoLink(form: FormData): Parsed<ClipPayload> {
  const url = cleanClipMediaUrl(form.get('videoUrl'))
  return url === null
    ? badRequest('動画の URL ではありません (http / https の動画だけを扱います)')
    : { ok: true, value: { kind: 'link', url } }
}

async function readFile(form: FormData): Promise<Parsed<ClipPayload>> {
  const file = form.get('file')
  if (!(file instanceof File)) {
    return badRequest('file フィールドがありません')
  }
  // 中身を写す前に見る。Content-Length の事前検査は chunked の要求では効かない
  const maxBytes = maxUploadBytes()
  if (file.size > maxBytes) {
    return badRequest(tooLargeMessage(maxBytes))
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  // 画像・動画以外 (音声・PDF・テキスト) は storeAttachment が受けてしまうので、
  // 振り分けに入る前に中身で断る。拡張が送るのは <img> の画像と <video> の動画だけ
  if (sniffVideoFormat(bytes) !== null) {
    return { ok: true, value: { kind: 'file', bytes, isVideo: true } }
  }
  if (sniffImageFormat(bytes) === null) {
    return badRequest('画像か動画ではないので投稿できません')
  }
  const maxImageBytes = maxAttachmentBytes()
  if (bytes.byteLength > maxImageBytes) {
    return badRequest(tooLargeMessage(maxImageBytes))
  }
  return { ok: true, value: { kind: 'file', bytes, isVideo: false } }
}

// ノートの作成に失敗すると、保存した画像は本文から参照されずに残る。
// 編集画面で貼って破棄した画像と同じ扱いで、ここで消すことはしない
function createClipNote(memo: string): Promise<NextResponse> {
  return runCommand('Web 画像の投稿', async () => {
    const itemId = newItemId()
    const result = await saveNote(itemId, memo, { kind: 'new' }, false)
    if (!result.ok) {
      console.error(`Web 画像の投稿でノートを作れませんでした (${itemId})`, result.state)
      return apiFail('ノートを作れませんでした', 500)
    }
    return apiOk({ itemId }, 201)
  })
}
