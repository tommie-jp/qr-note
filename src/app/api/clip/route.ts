import type { NextResponse } from 'next/server'
import { runCommand } from '@/lib/api/runCommand'
import { clipExtensionOriginEnv } from '@/lib/appEnv'
import { storeAttachment } from '@/lib/attachments/store'
import { saveNote } from '@/lib/commands/noteCommands'
import { newItemId } from '@/lib/items/itemId'
import { loadPhotoMetaMode } from '@/lib/prefs/photoMetaStore'
import { guardRequest } from '@/lib/route/guard'
import { type Parsed, parseFormBody } from '@/lib/route/parse'
import { apiFail, apiOk } from '@/lib/route/respond'
import {
  maxAttachmentBytes,
  megabytesLabel,
  MULTIPART_OVERHEAD_BYTES,
  tooLargeMessage,
} from '@/lib/uploads/limits'
import { checkUploadRequest } from '@/lib/uploads/request'
import { sniffImageFormat } from '@/lib/uploads/sniff/image'
import { buildClipMemo, cleanClipSource, cleanClipTitle } from '@/lib/webClip/clipMemo'

// Web 画像の投稿 (docs/137)。ブラウザ拡張の右クリック「QR-Note へ投稿する」から
// 画像 1 枚を受け取り、保存して、その画像を貼ったノートを 1 件作る。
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
  // 受けるのは画像だけなので、本文の上限も画像の上限 (動画の 30MB ではない)
  const maxBytes = maxAttachmentBytes()
  const rejection = checkClipRequest(request, maxBytes)
  if (rejection) {
    return rejection
  }
  const clip = await readClip(request, maxBytes)
  if (!clip.ok) {
    return clip.response
  }

  // 撮影情報 (docs/113) は画面から上げるときと同じく利用者の設定に従う
  const stored = await storeAttachment(clip.value.bytes, {
    fileName: null,
    maxBytes,
    photoMeta: () => loadPhotoMetaMode(guard.user),
  })
  if (!stored.ok) {
    return apiFail(stored.reason, 400)
  }
  return createClipNote(
    buildClipMemo({ title: clip.value.title, source: clip.value.source, imageUrl: stored.url }),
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
  readonly bytes: Uint8Array<ArrayBuffer>
  // cleanClipTitle / cleanClipSource を通した値
  readonly title: string | null
  readonly source: string | null
}

async function readClip(request: Request, maxBytes: number): Promise<Parsed<ClipBody>> {
  const form = await parseFormBody(request, {
    log: 'Web 画像の投稿の multipart 解析に失敗しました:',
    message:
      '投稿に失敗しました (本文が最後まで届きませんでした)。' +
      `画像が大きすぎる可能性があります (最大 ${megabytesLabel(maxBytes)})`,
  })
  if (!form.ok) {
    return form
  }
  const file = form.value.get('file')
  if (!(file instanceof File)) {
    return { ok: false, response: apiFail('file フィールドがありません', 400) }
  }
  if (file.size > maxBytes) {
    return { ok: false, response: apiFail(tooLargeMessage(maxBytes), 400) }
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  // 画像以外 (動画・音声・PDF・テキスト) は storeAttachment が受けてしまうので、
  // 振り分けに入る前に中身で断る。拡張が送るのは <img> の画像だけのはず
  if (sniffImageFormat(bytes) === null) {
    return { ok: false, response: apiFail('画像ではないので投稿できません', 400) }
  }
  return {
    ok: true,
    value: {
      bytes,
      title: cleanClipTitle(form.value.get('title')),
      source: cleanClipSource(form.value.get('source')),
    },
  }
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
