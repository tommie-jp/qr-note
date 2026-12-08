// 検索結果のビューア (docs/116) が出す 1 枚の名前 (ViewerTarget.name) から、
// 何を・どこから読むかを決める。名前は 2 通り:
//
//   自前の添付 … 保存名 (`abc.jpg`・`abc.mp4`)。/api/images/… から読む
//   外部の動画 … https の URL そのもの (docs/133 §11)。一覧のサムネの
//                「押すと再生」のためにビューアへ載せる
//
// 外部の物は**動画だけ**をビューアに載せる (画像のサムネは押すとノートが開く)。
// なので「外部の URL なら動画」と決めてよい。画像も載せるときはここを直す
import { isValidVideoName } from '../uploads/names'
import { isExternalSrc } from './externalSrc'
import { attachmentUrl, thumbUrl } from './memoImages'

export function isViewerVideo(name: string): boolean {
  return isValidVideoName(name) || isExternalSrc(name)
}

// 原寸 (動画は再生する物) の URL
export function viewerMediaSrc(name: string): string {
  return isExternalSrc(name) ? name : attachmentUrl(name)
}

// 先に敷く小さい絵 (画像のサムネ・動画の poster)。外部の物には無い
// (サーバーは外部の物の縮小版を作らない)
export function viewerPosterSrc(name: string): string | null {
  return isExternalSrc(name) ? null : thumbUrl(name)
}
