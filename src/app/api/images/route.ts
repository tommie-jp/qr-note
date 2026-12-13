import type { NextResponse } from 'next/server'
import { VIDEO_META_FAILED_MESSAGE, VIDEO_META_KEEP_HINT } from '@/lib/attachments/result'
import { storeAttachment } from '@/lib/attachments/store'
import { isDemoMode } from '@/lib/appEnv'
import { checkDemoUploadQuota } from '@/lib/demo/demoQuota'
import { loadPhotoMetaMode } from '@/lib/prefs/photoMetaStore'
import { guardRequest } from '@/lib/route/guard'
import { parseFormBody } from '@/lib/route/parse'
import { apiFail, apiOk } from '@/lib/route/respond'
import {
  maxAttachmentBytes,
  maxUploadBytes,
  megabytesLabel,
  tooLargeMessage,
} from '@/lib/uploads/limits'
import { checkUploadRequest } from '@/lib/uploads/request'
import { readVideoThumbFields } from '@/lib/uploads/videoThumbFields'

// memo エディタからの画像アップロード。UUID 名で images テーブルに保存し、
// 参照用の URL (/api/images/<name>) を返す。
//
// 形式の判定・変換・保存そのものは attachments/store.ts が持つ (ENEX インポートと
// 共有する)。ここに残すのは HTTP の作法 — 認証・CSRF・大きさ・応答の組み立て。
export async function POST(request: Request): Promise<NextResponse> {
  // 一番先に見る。ログインしていない相手のために本文を読む理由はない
  // (31MB まで受け取ってから断るのは、断り方として無駄が大きい)
  //
  // 第三者のページからの呼び出し (Sec-Fetch-Site) も本文の前に断る。下の
  // checkUploadRequest の Origin 検査と役目は重なる — Sec-Fetch-Site を送る
  // ブラウザは POST に必ず Origin も付けるので、ここで増えて断る正規の要求は
  // ない。それでも他の口と同じ門番を通し、口ごとの流儀の差を作らない
  // (docs/18 §9、判定の理由は auth/crossSite.ts)
  const guard = await guardRequest(request, { demo: 'allow' })
  if (!guard.ok) {
    return guard.response
  }

  const rejection = checkUploadRequest(request)
  if (rejection) {
    return apiFail(rejection.error, rejection.status)
  }

  // 読めなければ 400 を返すが原因はログに残す (parseFormBody。api/import と同じ理由)
  const form = await parseFormBody(
    request,
    {
      log: 'アップロードの multipart 解析に失敗しました:',
      // **「書き方が悪い」とだけ言わない。** ここへ来る現実の原因はほとんどが
      // 「本文が最後まで届かなかった」で、その筆頭が大きすぎるファイルである。
      // Content-Length を申告する普通の送信は上の checkUploadRequest が 413 で
      // 断るが、申告しない送信 (chunked) はそこを素通りし、Next.js の proxy が
      // 複製できる量 (next.config.ts の proxyClientMaxBodySize) で黙って切られて
      // ここへ落ちてくる。大きさの目安を添えて、次に何を疑えばよいか分かるように
      // する — かつてこの文言のせいで、上限超えの動画が「multipart の書き方の
      // 問題」に見えていた
      message:
        'アップロードに失敗しました (本文が最後まで届きませんでした)。' +
        `ファイルが大きすぎる可能性があります (最大 ${megabytesLabel(maxUploadBytes())})`,
    },
  )
  if (!form.ok) {
    return form.response
  }
  const file = form.value.get('file')

  if (!(file instanceof File)) {
    return apiFail('file フィールドがありません', 400)
  }

  // 原寸を Uint8Array に読む前に、申告サイズで弾けるものは弾く。
  // 上限はデモインスタンスでは縮む (docs/38 §5。maxUploadBytes が env で切り替え)
  if (file.size > maxUploadBytes()) {
    return apiFail(tooLargeMessage(maxUploadBytes()), 400)
  }

  // デモの総量クォータ (docs/39-デモ公開計画.md §2-1)。デモのときだけ、
  // 保存前に images の総バイト数を見て上限超過なら 507 で断る。DB を引くので
  // 認証・CSRF・サイズの安い検査をすべて通した後に置く
  const quota = await checkDemoUploadQuota(file.size)
  if (quota) {
    return apiFail(quota.error, quota.status)
  }

  // 動画のときだけ付くサムネの材料 (クライアントが動画から抜いた poster とコマ。
  // 41-QR-search/docs/14 §Phase3・docs/72)。枚数と申告サイズで切ってから読む。
  // 動画以外では無視され、中身の検証は attachments/storeVideo.ts が行う
  const { videoThumb, videoFrames } = await readVideoThumbFields(form.value)

  // ファイル名を渡すのはテキスト (txt/csv/md) の拡張子を決めるためだけ。
  // 名前そのものは保存名にならない (サーバ発番の UUID + 既知の拡張子)。
  // maxBytes は動画以外の 1 ファイル上限 (デモでは 2MB)。動画は
  // attachments/storeVideo.ts が MAX_VIDEO_BYTES で別に絞る
  const stored = await storeAttachment(new Uint8Array(await file.arrayBuffer()), {
    fileName: file.name,
    maxBytes: maxAttachmentBytes(),
    videoThumb,
    videoFrames,
    // 写真の撮影情報を消すか (docs/113-写真の撮影情報削除計画.md)。
    // 利用者の設定で決まる。デモ・未設定は「消す」(loadPhotoMetaMode が畳む)。
    // **関数で渡す** — 画像を保存すると決まってから引き、中身で断る経路では
    // DB に触れない (このファイルのテストの契約)
    photoMeta: () => loadPhotoMetaMode(guard.user),
  })
  if (!stored.ok) {
    return apiFail(withKeepHint(stored.reason), 400)
  }

  return apiOk({ url: stored.url }, 200)
}

// 動画の撮影情報を消せずに断ったとき、「残す」にすれば保存できると添える
// (docs/113-写真の撮影情報削除計画.md §10)。メニューで選べるのは画面から上げる人
// だけなので、案内はこの口で足す。デモはメニューに項目が無く、常に「消す」
function withKeepHint(reason: string): string {
  return reason === VIDEO_META_FAILED_MESSAGE && !isDemoMode()
    ? `${reason}。${VIDEO_META_KEEP_HINT}`
    : reason
}
