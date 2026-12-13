import type { NextResponse } from 'next/server'
import { fillVideoThumbs } from '@/lib/attachments/videoThumbFill'
import { guardRequest } from '@/lib/route/guard'
import { parseFormBody } from '@/lib/route/parse'
import { apiFail, apiOk } from '@/lib/route/respond'
import {
  MAX_VIDEO_ANIM_FRAME_BYTES,
  MAX_VIDEO_ANIM_FRAMES,
  MAX_VIDEO_THUMB_BYTES,
  MULTIPART_OVERHEAD_BYTES,
} from '@/lib/uploads/limits'
import { isValidVideoName } from '@/lib/uploads/names'
import { checkUploadRequest } from '@/lib/uploads/request'
import { readVideoThumbFields } from '@/lib/uploads/videoThumbFields'

interface RouteContext {
  params: Promise<{ name: string }>
}

// 絵だけを受ける口なので、本文の上限は動画のアップロードよりずっと小さい
// (poster 1 枚 + コマの上限枚数)。multipart のヘッダ分は別に足される
const MAX_THUMBS_BYTES =
  MAX_VIDEO_THUMB_BYTES + MAX_VIDEO_ANIM_FRAMES * MAX_VIDEO_ANIM_FRAME_BYTES

// 保存済みの動画に、一覧を開いたブラウザが作ったサムネを付け足す
// (docs/72-動画アニメサムネ計画.md §後から作る)。本文はアップロードと同じ項目
// (thumb = poster、thumbFrames = 動くサムネのコマ)。空いている列だけを埋める。
//
// デモでは閉じる。デモの動画は編集画面から入れた物で、その時にサムネが付く
export async function POST(request: Request, { params }: RouteContext): Promise<NextResponse> {
  // ログイン + CSRF。本文を読む前に断る (api/images と同じ流儀・順)
  const guard = await guardRequest(request, { demo: 'deny' })
  if (!guard.ok) {
    return guard.response
  }
  const rejection = checkUploadRequest(request, MAX_THUMBS_BYTES + MULTIPART_OVERHEAD_BYTES)
  if (rejection) {
    return apiFail(rejection.error, rejection.status)
  }

  // 名前の検算が先。この後 DB へ渡す値なので書式を確かめる。サムネを後から
  // 付けるのは動画だけ (画像のサムネはサーバが自分で作れる)
  const { name } = await params
  if (!isValidVideoName(name)) {
    return apiFail('動画の保存名ではありません', 400)
  }

  const form = await parseFormBody(request, {
    log: 'サムネの付け足しの multipart 解析に失敗しました:',
    message: 'サムネを受け取れませんでした (本文が最後まで届きませんでした)',
  })
  if (!form.ok) {
    return form.response
  }

  const state = await fillVideoThumbs(name, await readVideoThumbFields(form.value))
  if (state === null) {
    return apiFail('動画が見つかりません', 404)
  }
  // 作れなかった (コマが足りない等) も 200 で返す。どの絵があるかは data で伝える —
  // 呼び手はそれを見て、この端末ではもう試さないと決める (lib/video/thumbBackfill.ts)
  return apiOk(state, 200)
}
