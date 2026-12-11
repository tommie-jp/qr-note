// Web 画像の投稿 (docs/137) で作るノートの本文。
//
// 題と出典の URL は**他人のページ由来の文字**で、拡張が tab.title と
// info.linkUrl / pageUrl をそのまま送ってくる。本文に入れる前にここで無害化する。
// 守りたいのは表示の XSS だけではない (それは描画側の sanitize が持つ) —
// 本文はタグ (#語) やプロパティ (key=value) の正本でもあるので、題がそれらに
// 化けると検索の派生列が汚れる。DB にも Request にも触らない純関数として置く。

import { xPostRef } from '@/lib/external/xPostUrl'

// 題の長さ。X の題は「名前 on X: "本文…" / X」で、本文が長いと 300 字を超える
export const MAX_CLIP_TITLE_LENGTH = 200
// 出典の URL の長さ。追跡用のクエリで膨れた URL は捨てる (無くてもノートは成立する)
export const MAX_CLIP_SOURCE_LENGTH = 2048

// 改行・制御文字・行区切り・書式文字 (双方向の上書きなど) を空白にする
const UNSAFE_CHARS = /[\p{Cc}\p{Cf}\u2028\u2029]/gu
const SPACES = /\s+/gu

// 記法に使われる文字を、似た形の**記法でない**文字に置き換える表。
//
// バックスラッシュで打ち消す形は採らない。理由は 2 つ:
//   - 表示側の独自記法 (タグのリンク・答え隠し・文字の色) は、CommonMark が
//     打ち消しを外した後の text ノードに正規表現を掛ける。`\#語` も `#語` に戻って
//     タグのリンクになり、`\|\|` も答え隠しになる (2026-12-11 のレビューで実測)
//   - 一覧の要約 (markdown/memoSummary.ts) は打ち消しを外さないので、題が
//     `\#` のまま一覧に出る
// 全角の ＃ と ＝ もタグ・プロパティの記号なので (tags.ts・props.ts)、全角に
// 寄せるだけでは足りない。この 2 つは別の字 (♯・꞊) にする
const LOOKALIKES: Readonly<Record<string, string>> = {
  '#': '♯', '＃': '♯', // 見出し・タグ
  '=': '꞊', '＝': '꞊', // プロパティ行
  '|': '｜', // 表・答え隠し
  '{': '｛', '}': '｝', // 文字の色
  $: '＄', // 数式
  '<': '＜', '>': '＞', '&': '＆', // HTML・実体参照・自動リンク・引用
  '[': '［', ']': '］', '!': '！', // リンク・画像・脚注
  '*': '＊', _: '＿', '`': '｀', '~': '～', // 強調・コード・取り消し線
  '\\': '＼', // 打ち消し・改行
}
// u フラグの正規表現は、構文に使う記号しか \\ で打ち消せない (全角や # は不可)
const REGEX_SYNTAX = /[\\\]\[^\-{}()|$*+?./]/gu
const LOOKALIKE_CHARS = new RegExp(
  `[${Object.keys(LOOKALIKES).join('').replace(REGEX_SYNTAX, '\\$&')}]`,
  'gu',
)

// 行頭でだけ効く記法 (箇条書き・番号つき・折りたたみ ::: )。行の途中の - . : ) は
// ただの文字なので触らない
const LINE_START: readonly (readonly [RegExp, string])[] = [
  [/^-/u, '－'],
  [/^\+/u, '＋'],
  [/^:/u, '：'],
  [/^(\d+)\./u, '$1．'],
  [/^(\d+)\)/u, '$1）'],
]

// 正規表現に掛ける前に切る量。題は 1 行に畳むので、空白の続く長い入力でも
// これだけ見れば MAX_CLIP_TITLE_LENGTH 字は残る見込み。数 MB の題を送られても
// 全体を走査しない
const RAW_TITLE_SCAN_LENGTH = MAX_CLIP_TITLE_LENGTH * 8

export function cleanClipTitle(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null
  }
  const plain = raw
    .slice(0, RAW_TITLE_SCAN_LENGTH)
    .replace(UNSAFE_CHARS, ' ')
    .replace(SPACES, ' ')
    .trim()
  if (plain === '') {
    return null
  }
  // 数えるのはコードポイント (絵文字を割らない)。置き換えは 1 字 → 1 字なので、
  // 切るのは前でも後でもよい
  const cut = Array.from(plain).slice(0, MAX_CLIP_TITLE_LENGTH).join('').trimEnd()
  const replaced = cut.replace(LOOKALIKE_CHARS, (c) => LOOKALIKES[c] ?? c)
  return LINE_START.reduce((text, [pattern, to]) => text.replace(pattern, to), replaced)
}

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:'])

export function cleanClipSource(raw: unknown): string | null {
  // 長さは読む前にも見る (数 MB の URL を URL パーサに掛けない)。
  // 読んだ後の href は %xx で伸びるので、下でもう一度見る
  if (typeof raw !== 'string' || raw === '' || raw.length > MAX_CLIP_SOURCE_LENGTH) {
    return null
  }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    return null
  }
  // https://user:pass@host/ の資格情報を本文 (git 履歴にも残る) に書かない
  if (url.username !== '' || url.password !== '') {
    return null
  }
  // URL.href は空白・<・>・" を %xx にする (WHATWG URL の percent-encode set)。
  // だから <…> の自動リンクに入れても外へ抜けない
  const href = url.href
  return href.length > MAX_CLIP_SOURCE_LENGTH ? null : href
}

// X 以外の Web の動画を「URL だけ」で貼るときの URL (docs/137 §3-6)。検査は出典と
// 同じで、加えて括弧とバックスラッシュを %xx にする。URL.href は ( ) と (クエリの) \ を
// そのまま残すので、`![](…)` に入れると `)` で記法の外へ抜けられ、末尾の `\` は
// 閉じ括弧を打ち消す
export function cleanClipMediaUrl(raw: unknown): string | null {
  const escaped = cleanClipSource(raw)
    ?.replaceAll('\\', '%5C')
    .replaceAll('(', '%28')
    .replaceAll(')', '%29')
  // 1 文字が 3 文字に伸びるので、上限はもう一度見る
  return escaped === undefined || escaped.length > MAX_CLIP_SOURCE_LENGTH ? null : escaped
}

// 本文に貼る画像・動画 1 つ。url はサーバが発番した /api/images/<name> か、
// parseClipXVideo が組み直した X の投稿の URL なので、打ち消さずに入れてよい
export interface ClipMedia {
  readonly url: string
  // 画像は空、保存した動画は 'video' (編集画面で貼ったときと同じ。attachmentAlt)
  readonly alt: '' | 'video'
}

export interface ClipMemoInput {
  // cleanClipTitle / cleanClipSource を通した値
  readonly title: string | null
  readonly source: string | null
  readonly media: ClipMedia
}

// Web から投稿したノートに必ず付けるタグ。先頭行は一覧の題になるので、本文の最後に置く
export const CLIP_TAG = '#webclip'

export function buildClipMemo({ title, source, media }: ClipMemoInput): string {
  const blocks = [
    ...(title === null ? [] : [title]),
    `![${media.alt}](${media.url})`,
    ...(source === null ? [] : [`出典: <${source}>`]),
    CLIP_TAG,
  ]
  return `${blocks.join('\n\n')}\n`
}

export interface ClipXVideo {
  readonly id: string
  // 投稿の中の何本目か (1 から)
  readonly index: number
  // 本文に貼る URL。閲覧が X の動画として描く形 (docs/133 §9)
  readonly url: string
}

// 拡張が送ってきた X の投稿の URL を読む (docs/137 §3-5)。
//
// **送られた文字列は本文に入れない。** xPostRef は投稿の形を頭から見るだけで、
// 後ろの ?…# は問わない。そのまま `![](…)` に入れると、`)` を混ぜた URL で記法の
// 外へ抜けられる。番号とユーザー名だけを取り、URL は組み直す
export function parseClipXVideo(raw: unknown): ClipXVideo | null {
  if (typeof raw !== 'string') {
    return null
  }
  const ref = xPostRef(raw)
  if (ref === null) {
    return null
  }
  // xPostRef が通った = パスの 1 段目は 1〜15 字の英数字と _ (X のユーザー名)
  const user = new URL(raw).pathname.split('/')[1]
  return {
    id: ref.id,
    index: ref.index,
    url: `https://x.com/${user}/status/${ref.id}/video/${ref.index}`,
  }
}
