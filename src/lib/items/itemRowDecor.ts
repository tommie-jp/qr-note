// 一覧の 1 行 (ItemRow) に何を出すかの導出 (docs/23-検索結果表示モード計画.md)。
// 見た目の部品 (components/item/) から、React を持たない判断だけをここへ出した。
//
// ItemRow は検索一覧 (client の ItemList) とゴミ箱 (server の TrashList) の
// 両方から描かれるので、ここにも server-only / client-only は付けない。

import type { Item } from '@/generated/prisma/client'
import { externalThumbs, type ExternalThumbInfo } from '@/lib/images/externalThumbs'
import { thumbInfos } from '@/lib/images/memoImages'
import { memoPreview } from '@/lib/markdown/memoPreview'
import { memoSummary } from '@/lib/markdown/memoSummary'
import {
  DEFAULT_LAYOUT_FIELDS,
  type RowDateKey,
  type RowFields,
} from '@/lib/prefs/listDisplay'
import type { RowLayout } from '@/lib/prefs/viewMode'

// 1 行の描き方 (docs/135 §1)。レイアウト・出す項目・日付に出す列の組。
// 画像表示は ImageMasonry が描くのでここには来ない (ItemList がリストに
// 畳んでから渡す)。型で 'image' を締め出して前提を保証する
export interface RowView {
  layout: RowLayout
  fields: RowFields
  dateKey: RowDateKey
}

// 既定はリストの既定 (今までの 小 と同じ見た目)
export const DEFAULT_ROW_VIEW: RowView = {
  layout: 'list',
  fields: DEFAULT_LAYOUT_FIELDS.list,
  dateKey: 'updatedAt',
}

type RowItem = Pick<Item, 'memo'>

// 行の大きさ。サムネの寸法と縮小プレビューの枠を決める。
//
//   sm … リストで題だけの行 (1 行ぶん)。今までの 小
//   md … リストでタグか本文を出す行 (2 行ぶん)。今までの 中
//   lg … グリッドのカード。今までの 大
export type RowSize = 'sm' | 'md' | 'lg'

export function rowSizeOf(view: Pick<RowView, 'layout' | 'fields'>): RowSize {
  if (view.layout === 'grid') {
    return 'lg'
  }
  return view.fields.tags || view.fields.body ? 'md' : 'sm'
}

// サムネの一辺 (px)。**行の高さに合わせる**: sm は 1 行分、md は 2 行分、
// lg は 5 行分。width/height 属性にも渡して、読み込み前から場所を取らせる
// (画像が届いた瞬間に行が飛び跳ねないように)。
export const THUMB_PX: Record<RowSize, number> = {
  sm: 24,
  md: 40,
  lg: 96,
}
export const THUMB_SIZE_CLASS: Record<RowSize, string> = {
  sm: 'size-6',
  md: 'size-10',
  lg: 'size-24',
}

// カードの 2 枚目以降のサムネ。2 枚を縦に積んで (46 + 4 + 46) 1 枚目の 96px に揃える
export const CARD_EXTRA_THUMB_PX = 46
export const CARD_EXTRA_THUMB_SIZE_CLASS = 'size-[46px]'

// 2 枚目以降のサムネを行の幅 (li の @container) で出し入れするクラス。
// 狭い行で並べきると題が潰れるので、幅に応じて減らす:
//
//   sm・md … 2・3 枚目は 20rem から、4・5 枚目は 32rem から
//   lg     … 2・3 枚目 (縦の 1 列) は常に、4・5 枚目 (2 列目) は 32rem から
//
// hidden と flex を同じ要素で競わせない (並び順任せになる) ため、出すときの
// display は変種の側だけが持つ。1 枚目は常に出す
export function extraThumbClass(size: RowSize, index: number): string {
  if (index === 0 || (size === 'lg' && index <= 2)) {
    return 'flex'
  }
  return index <= 2 ? 'hidden @xs:flex' : 'hidden @lg:flex'
}

// 一度も描いていない行の見積もりの高さ (rem)。実測は 小 37px・中 55px・
// 大 122px (docs/122 §10-2)。本文 (リストは 2 行) とタグの行を足し引きする。
// 一覧の末尾の空の枠 (search/placeholderPlan.ts) も同じ値を使い、
// 埋まったときに位置がずれにくくする
export function rowHeightRem(view: Pick<RowView, 'layout' | 'fields'>): RowHeightRem {
  const { img, tags, body } = view.fields
  if (view.layout === 'grid') {
    if (img || body) {
      return '7.5'
    }
    return tags ? '4' : '2.75'
  }
  if (body) {
    return tags ? '5.75' : '4.5'
  }
  return tags ? '3.5' : '2.25'
}

export type RowHeightRem = '2.25' | '2.75' | '3.5' | '4' | '4.5' | '5.75' | '7.5'

// 画面外の行はスタイル・レイアウト・描画を飛ばす (docs/122 §10-2)。値は
// 上の見積もりの高さ。rem で持ち、文字サイズの倍率 (root の rem) に追随させる。
// auto … 一度描いた行は実際の高さを覚えるので、スクロールバーと
// AutoLoadMore の「スクロールできるか」が見積もりでずれ続けない。スワイプ行
// (SwipeToTrashRow) の li にだけ付ける — 切り取り (overflow-hidden) を元から
// 持つのがそこだけなので。
// **クラス名は表に全部書く** — Tailwind はソース中の完全なクラス名しか拾わない
const ROW_SKIP_OFFSCREEN_CLASS: Record<RowHeightRem, string> = {
  '2.25': '[content-visibility:auto] [contain-intrinsic-size:auto_2.25rem]',
  '2.75': '[content-visibility:auto] [contain-intrinsic-size:auto_2.75rem]',
  '3.5': '[content-visibility:auto] [contain-intrinsic-size:auto_3.5rem]',
  '4': '[content-visibility:auto] [contain-intrinsic-size:auto_4rem]',
  '4.5': '[content-visibility:auto] [contain-intrinsic-size:auto_4.5rem]',
  '5.75': '[content-visibility:auto] [contain-intrinsic-size:auto_5.75rem]',
  '7.5': '[content-visibility:auto] [contain-intrinsic-size:auto_7.5rem]',
}

export function rowSkipOffscreenClass(view: Pick<RowView, 'layout' | 'fields'>): string {
  return ROW_SKIP_OFFSCREEN_CLASS[rowHeightRem(view)]
}

// 1 枚ずつが独立したカードの枠。リストでは ul が枠を持ち区切り線で仕切るが、
// グリッドに並べるときは ul は器でしかないので、枠と地色は各カードが持つ。
// スワイプ有効時は SwipeToTrashRow の li に足すクラスとして渡す
// (見た目の定義を 2 か所に散らさない。docs/43 §9-2)
export const CARD_FRAME_CLASS = 'h-full rounded border border-gray-200 bg-white'

// 見出し・本文プレビューの中身。数式入りは KaTeX 済み HTML、それ以外は素の文字
export type RowText =
  | { kind: 'math'; html: string }
  | { kind: 'plain'; text: string }

// 見出し。
//
// 数式入りは KaTeX 済み HTML を優先する。math 側があるときは memoSummary を
// 呼ばない — この部品は client 束にも入るので、捨てるだけの本文パースを SSR と
// hydration の 2 回やらないため。
//
// 見出しが空でも文字を置く。**当たり判定のため**で、飾りではない —
// 見出しのリンクは stretched link の基準 (::after inset-0) なので、中身が
// 空だと箱ごと高さ 0 になり、行のどこを押してもノートが開かなくなる。
// 画像だけのノートやゴミ箱の空ノートで実際に起きる。
// mathTitle が来るのは要約が数式を含むとき (markdown/mathText.ts の足切り) なので、
// 「(空のノート)」の受け皿と衝突しない
export function rowTitle(item: RowItem, mathTitle?: string): RowText {
  if (mathTitle) {
    return { kind: 'math', html: mathTitle }
  }
  const text = memoSummary(item.memo)
  return { kind: 'plain', text: text || '(空のノート)' }
}

// 本文の抜粋。空文字なら出さない (hasRowText)
export function rowPreview(item: RowItem, mathPreview?: string): RowText {
  if (mathPreview) {
    return { kind: 'math', html: mathPreview }
  }
  return { kind: 'plain', text: memoPreview(item.memo) }
}

export function hasRowText(text: RowText): boolean {
  return text.kind === 'math' || text.text !== ''
}

// 行の顔 (右端のサムネ枠) に何を出すか。
//
// 顔の優先順位: 画像/動画 → 回路図 → ノート全体プレビュー (docs/68 §1、
// docs/70)。画像・回路図があるノートは今までどおりの見た目を保ち、
// 文字だけだったノートにだけ本文の縮小プレビューが加わる。
//
// サムネにできる添付 (画像 or 動画 poster)。音声・PDF・テキストは thumb を
// 持たないので対象外 (一覧では文字だけ)。動画は poster を出し、無ければ
// RowThumb がアイコンへ切り替える (41-QR-search/docs/14 §Phase4)
//
// 画像/動画は本文の出現順に最大 ROW_THUMB_MAX 枚を並べる (thumbs は 1 枚以上)。
// 何枚まで見せるかは行の幅で決まる (rowParts.tsx の EXTRA_THUMB_CLASS)
export const ROW_THUMB_MAX = 5

export type RowThumbInfo = { name: string; isVideo: boolean }

// 行のサムネ 1 枚。自前の添付 (name) か、本文に包んだ外部の画像・動画 (url。
// docs/133-外部メディア表示計画.md §10) のどちらか
export type RowThumbEntry = RowThumbInfo | ExternalThumbInfo

export function isExternalThumb(entry: RowThumbEntry): entry is ExternalThumbInfo {
  return 'url' in entry
}

export type RowFace =
  | { kind: 'image'; thumbs: RowThumbEntry[] }
  // 回路図の SVG の hash (docs/124 §1)
  | { kind: 'circuit'; hash: string }
  | { kind: 'preview' }
  | null

export function rowFace(
  item: RowItem,
  { circuitThumb, hasNotePreview }: { circuitThumb?: string; hasNotePreview: boolean },
): RowFace {
  // 自前の添付を先に、外部の画像・動画をその後に並べる。本文の出現順に
  // 混ぜないのは、2 つの抽出が別の規則で走るため (自前は保存名の検算、外部は
  // 種類の振り分け)。顔 (1 枚目) は、添付があれば必ず添付になる
  const own = thumbInfos(item.memo, ROW_THUMB_MAX)
  const thumbs: RowThumbEntry[] = [
    ...own,
    ...externalThumbs(item.memo, ROW_THUMB_MAX - own.length),
  ]
  if (thumbs.length > 0) {
    return { kind: 'image', thumbs }
  }
  if (circuitThumb) {
    return { kind: 'circuit', hash: circuitThumb }
  }
  return hasNotePreview ? { kind: 'preview' } : null
}

// タグの行を出すか。項目の「タグ」が入っていて、ノートにタグがあるとき
export function showsRowTags(view: Pick<RowView, 'fields'>, tags: readonly string[]): boolean {
  return view.fields.tags && tags.length > 0
}

// 日付に出す値 (項目の「日付」が切れていれば null)
export function rowDate(
  item: Pick<Item, 'createdAt' | 'updatedAt'>,
  view: Pick<RowView, 'fields' | 'dateKey'>,
): Date | null {
  return view.fields.date ? item[view.dateKey] : null
}

// 枠内のどこを押してもノートが開くようにする (stretched link)。
//
// 行全体を <a> で包むことはできない。タグは別の行き先 (タグ検索) を持つので
// リンクの入れ子になり、HTML として不正で挙動も壊れる。そこでリンクは
// タイトルの 1 つに保ったまま、その ::after を枠いっぱいに広げて当たり判定
// だけを大きくする。href は本物のリンクのままなので、中クリックで新しいタブ・
// 右クリックで URL コピーも今までどおり効く。
//
// 上に出したい物 (タグ・補助行) は relative z-10 で膜より前に出す。
//
// **選択モードでは敷かない。** チェックボックスまで膜が覆って押せなくなる
// うえ、選んでいる最中に枠へ触れるたびノートへ飛んでしまう
export function stretchedLinkClass(isSelecting: boolean): string {
  return isSelecting ? '' : 'after:absolute after:inset-0'
}

// プレビューで開いている行の地色 (docs/86 §4)。選択中は hover ごと選択色に
// 寄せる — hover の灰色に負けると、触れるたびに目印が消える。
//
// 色は CSS 変数で受ける (docs/88-選択行の色計画.md)。利用者が選んだ色を
// layout.tsx が html に立て、既定は globals.css の :root が持つ。
// クラス名を色ごとに書き分けない — Tailwind はソース中の完全なクラス名しか
// 拾わないので、6 色ぶんを全部並べることになる
export function rowTintClass(selected: boolean): string {
  return selected
    ? 'bg-[var(--row-tint-bg)] hover:bg-[var(--row-tint-bg)] active:bg-[var(--row-tint-active)]'
    : 'hover:bg-gray-50 active:bg-gray-100'
}
