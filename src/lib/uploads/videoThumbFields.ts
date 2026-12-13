// 動画のサムネの材料 (クライアントが動画から抜いた絵) を multipart から読む。
// 動画のアップロード (api/images) と、後からの付け足し (api/images/[name]/thumbs。
// docs/72-動画アニメサムネ計画.md §後から作る) が同じ読み方をする。
//
// ここで見るのは**枚数と申告サイズだけ**。中身の検査 (形式) と作り直しは
// attachments/storeVideo.ts・videoThumbFill.ts が持つ。

import {
  MAX_VIDEO_ANIM_FRAME_BYTES,
  MAX_VIDEO_ANIM_FRAMES,
  MAX_VIDEO_THUMB_BYTES,
} from './limits'

// フォームの項目名。送る側 (components/editor/uploadImageXhr.ts・
// lib/video/thumbBackfill.ts) と揃える
export const VIDEO_THUMB_FIELD = 'thumb'
export const VIDEO_FRAMES_FIELD = 'thumbFrames'

export interface VideoThumbFields {
  // 静止サムネ (poster) の元絵。無い・大きすぎるときは null
  readonly videoThumb: Uint8Array<ArrayBuffer> | null
  // 動くサムネのコマ。並び順がそのままコマ送りの順
  readonly videoFrames: Uint8Array<ArrayBuffer>[]
}

export async function readVideoThumbFields(form: FormData): Promise<VideoThumbFields> {
  // **バッファする前に申告サイズで弾く** — 上限超過の thumb はメモリに読まず
  // poster 無しとして扱う
  const thumbField = form.get(VIDEO_THUMB_FIELD)
  const videoThumb =
    thumbField instanceof File &&
    thumbField.size > 0 &&
    thumbField.size <= MAX_VIDEO_THUMB_BYTES
      ? new Uint8Array(await thumbField.arrayBuffer())
      : null

  // コマも**バッファする前に枚数と申告サイズで切る** — ここを素通しさせると、
  // コマを何百枚も付けた 1 回の POST でメモリを潰せる。上限を超えたぶんは
  // 黙って捨てる (動くサムネは無くても静止サムネで一覧は成立する)。
  // 同じ名前で複数付くので getAll で受ける
  const videoFrames = await Promise.all(
    form
      .getAll(VIDEO_FRAMES_FIELD)
      .filter(
        (field): field is File =>
          field instanceof File &&
          field.size > 0 &&
          field.size <= MAX_VIDEO_ANIM_FRAME_BYTES,
      )
      .slice(0, MAX_VIDEO_ANIM_FRAMES)
      .map(async (field) => new Uint8Array(await field.arrayBuffer())),
  )
  return { videoThumb, videoFrames }
}
