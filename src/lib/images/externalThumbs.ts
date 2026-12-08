// 一覧の行のサムネに出す外部の画像・動画 (docs/133-外部メディア表示計画.md §10)。
//
// 自前の添付のサムネ (memoImages.ts の thumbInfos) と並べて、本文に
// `![](https://…)` で包んだ外部の画像・動画・X の投稿を拾う。素の URL は拾わない
// (閲覧と同じく、表示するのは包んだ物だけ)。
//
// 閲覧 (client) とゴミ箱 (server) の両方から読むので、純関数だけを置く。
import { xPostRef } from '../external/xPostUrl'
import { stripCode } from '../markdown/tags/tags'
import { isExternalSrc } from './externalSrc'
import { classifyImgSrc } from './imgSrcKind'
import { firstThumbInfo } from './memoImages'

// サムネの描き方。x は X の投稿 (実体の URL をサーバーに引かせる。§9)
export type ExternalThumbMedia = 'image' | 'video' | 'x'

export interface ExternalThumbInfo {
  readonly url: string
  readonly media: ExternalThumbMedia
}

// 画像記法の src (memoImages.ts と同じ規則)
const IMAGE_SYNTAX = /!\[[^\]]*\]\(([^)\s]+)\)/g

// 足切り。外部 URL の画像記法が 1 つも無い本文は走査しない (一覧は全行で呼ぶ)
const EXTERNAL_SYNTAX_HINT = '](https://'

function thumbMedia(url: string): ExternalThumbMedia | null {
  if (!isExternalSrc(url)) {
    return null
  }
  if (xPostRef(url) !== null) {
    return 'x'
  }
  const { kind } = classifyImgSrc(url)
  // 音声・PDF・テキストは絵が無いので出さない。拡張子の無い URL は画像として試す
  // (読めなければ部品がアイコンに替える)
  if (kind === 'image' || kind === 'video') {
    return kind
  }
  return null
}

// 本文の外部の画像・動画を出現順・重複除去で max 件まで返す
export function externalThumbs(memo: string, max: number): ExternalThumbInfo[] {
  if (max <= 0 || !memo.includes(EXTERNAL_SYNTAX_HINT)) {
    return []
  }
  const seen = new Set<string>()
  const thumbs: ExternalThumbInfo[] = []
  for (const match of stripCode(memo).matchAll(IMAGE_SYNTAX)) {
    const url = match[1]
    const media = thumbMedia(url)
    if (media === null || seen.has(url)) {
      continue
    }
    seen.add(url)
    thumbs.push({ url, media })
    if (thumbs.length >= max) {
      break
    }
  }
  return thumbs
}

// 一覧の行の顔が画像の帯 (自前の添付か外部の画像・動画) になるか。
// 顔の優先順位 (rowFace) の 1 段目に当たるノートを、下ごしらえ (本文プレビュー・
// 回路図サムネ) の足切りで外すのに使う — 外部の画像だけのノートも、引いた
// プレビューや回路図は使われない (優先順位の正本は items/itemRowDecor.ts の rowFace)
export function hasRowThumb(memo: string): boolean {
  return firstThumbInfo(memo) !== null || externalThumbs(memo, 1).length > 0
}

// X の画像 (pbs.twimg.com) の縮小版。X の画像は拡張子を `?format=` に移し、
// `name=` で大きさを選べる。240x240 は大表示の 96px (高精細で 2〜3 倍) に足りる。
// 動画の最初の 1 枚で実測 92KB → 11KB (2026-12-08)。`….jpg?name=thumb` の形は
// 動画の 1 枚には効かない (原寸のまま) ので使わない。形の違う URL は触らない
const PBS_IMAGE_RE = /^(https:\/\/pbs\.twimg\.com\/[^?#]+)\.(jpe?g|png|webp)$/i

export function xImageThumbUrl(url: string): string {
  const match = PBS_IMAGE_RE.exec(url)
  return match === null ? url : `${match[1]}?format=${match[2].toLowerCase()}&name=240x240`
}
