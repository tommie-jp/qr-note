// 保存済みの動画に、後からサムネ (静止 poster・動くサムネ) を付け足す
// (docs/72-動画アニメサムネ計画.md §後から作る)。
//
// サーバは動画をデコードできない (ffmpeg を持ち込まない。video/videoAnim.ts の
// 冒頭)。だからサムネを作れるのは、コマを抜けるブラウザが動画を持っている
// ときだけ — アップロードの時か、一覧でその動画を見ている時である。ここは後者の
// 受け口で、右クリック投稿 (docs/137) のようにサーバが動画を取ってきた経路と、
// 動くサムネの実装より前に入れた動画を救う。
//
// **空いている列だけを埋め、既にある絵は書き換えない。** サムネは 1 年 immutable で
// 配っている (api/images/[name]/route.ts の IMMUTABLE_CACHE) ので、中身を替えると
// 端末ごとに違う絵が残る。同じ動画に 2 つの端末が同時に送ってきても、先に
// 入ったほうが残る (updateMany の where で null のときだけ書く)。
import 'server-only'
import { prisma } from '@/lib/db'
import { makeThumbnail } from '@/lib/images/thumbnail'
import { isValidVideoAnimFrame, isValidVideoThumb } from '@/lib/uploads/sniff/video'
import { makeVideoAnim } from '@/lib/video/videoAnim'
import type { VideoThumbSources } from './storeVideo'

// 付け足した後に、その動画がどのサムネを持っているか
export interface VideoThumbState {
  readonly poster: boolean
  readonly anim: boolean
}

// いまある列を、中身を読まずに確かめる (動くサムネは最大 300KB ある)
async function currentState(name: string): Promise<VideoThumbState | null> {
  const rows = await prisma.$queryRaw<{ poster: boolean; anim: boolean }[]>`
    SELECT thumb IS NOT NULL AS poster, thumb_anim IS NOT NULL AS anim
    FROM images WHERE name = ${name}
  `
  return rows[0] ?? null
}

// 作り方はアップロードの時 (storeVideo.ts) と同じ — 安い検査で弾いてから sharp で
// 作り直す。受け取った絵をそのまま保存しない
async function fillPoster(name: string, source: Uint8Array<ArrayBuffer>): Promise<boolean> {
  if (!isValidVideoThumb(source)) {
    return false
  }
  const thumb = await makeThumbnail(source, `video poster (後から) ${name}`)
  if (thumb === null) {
    return false
  }
  await prisma.image.updateMany({ where: { name, thumb: null }, data: { thumb } })
  return true
}

async function fillAnim(name: string, frames: Uint8Array<ArrayBuffer>[]): Promise<boolean> {
  const thumbAnim = await makeVideoAnim(
    frames.filter(isValidVideoAnimFrame),
    `video anim (後から) ${name}`,
  )
  if (thumbAnim === null) {
    return false
  }
  await prisma.image.updateMany({ where: { name, thumbAnim: null }, data: { thumbAnim } })
  return true
}

// name は呼び手が isValidVideoName で確かめてから渡す。行が無ければ null
export async function fillVideoThumbs(
  name: string,
  sources: VideoThumbSources,
): Promise<VideoThumbState | null> {
  const before = await currentState(name)
  if (before === null) {
    return null
  }
  const poster =
    before.poster || (sources.videoThumb ? await fillPoster(name, sources.videoThumb) : false)
  const anim = before.anim || (await fillAnim(name, sources.videoFrames ?? []))
  return { poster, anim }
}
