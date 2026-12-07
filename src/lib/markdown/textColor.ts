// 文字の色と蛍光ペン `{red:文字}` / `{蛍光黄:文字}` の表と走査
// (DB にも React にも依らない純関数。docs/132-文字色計画.md)。
//
// **色名と色の対はここ 1 か所に置く。** 書式メニュー・remark プラグイン・
// サニタイズの許可・編集のライブプレビュー・要約の剥がしが、どれもここから読む。
// 実際の色は globals.css の class に書く (本文に入るのは色名だけなので、
// 色味を直しても本文は書き換えずに済む)。表と CSS が揃っていることは
// textColor.test.ts が globals.css を読んで確かめる。

export type TextStyleKind = 'color' | 'marker'

export interface TextStyle {
  // 正本の名前 (英語)。書式メニューが本文に書くのはこれ
  readonly key: string
  // 日本語の名前。`{赤:文字}` と書いても同じ色になる
  readonly ja: string
  readonly kind: TextStyleKind
  // 閲覧と編集の両方で付ける class
  readonly className: string
}

const COLOR_CLASS_PREFIX = 'note-color-'
const MARKER_CLASS_PREFIX = 'note-marker-'
// 蛍光ペンの名前の頭。英語は `bg-yellow`、日本語は `蛍光黄`
const MARKER_KEY_PREFIX = 'bg-'
const MARKER_JA_PREFIX = '蛍光'

// 文字の色 (24 色)。**どれも白地で読める濃さ** (明暗比 4.5:1 以上。
// 値は globals.css)。並びは色相の順で、書式メニューの升目もこの順に並ぶ
const COLOR_NAMES: ReadonlyArray<readonly [key: string, ja: string]> = [
  ['red', '赤'],
  ['crimson', '紅'],
  ['pink', '桃'],
  ['magenta', '赤紫'],
  ['purple', '紫'],
  ['violet', '菫'],
  ['indigo', '藍'],
  ['navy', '紺'],
  ['blue', '青'],
  ['sky', '空色'],
  ['cyan', '水色'],
  ['teal', '青緑'],
  ['green', '緑'],
  ['emerald', '深緑'],
  ['lime', '黄緑'],
  ['olive', '鶯'],
  ['yellow', '黄'],
  ['amber', '山吹'],
  ['orange', '橙'],
  ['brown', '茶'],
  ['maroon', '小豆'],
  ['gray', '灰'],
  ['slate', '鼠'],
  ['black', '黒'],
]

// 蛍光ペン (背景の色)。文字の色は変えない
const MARKER_NAMES: ReadonlyArray<readonly [key: string, ja: string]> = [
  ['yellow', '黄'],
  ['green', '緑'],
  ['blue', '青'],
  ['pink', '桃'],
  ['orange', '橙'],
  ['purple', '紫'],
]

export const TEXT_COLORS: readonly TextStyle[] = COLOR_NAMES.map(([key, ja]) => ({
  key,
  ja,
  kind: 'color',
  className: `${COLOR_CLASS_PREFIX}${key}`,
}))

export const MARKER_COLORS: readonly TextStyle[] = MARKER_NAMES.map(([key, ja]) => ({
  key: `${MARKER_KEY_PREFIX}${key}`,
  ja: `${MARKER_JA_PREFIX}${ja}`,
  kind: 'marker',
  className: `${MARKER_CLASS_PREFIX}${key}`,
}))

export const TEXT_STYLES: readonly TextStyle[] = [...TEXT_COLORS, ...MARKER_COLORS]

// サニタイズに通す class の一覧 (span の className の許可リストに載せる)
export const TEXT_STYLE_CLASSES: readonly string[] = TEXT_STYLES.map(
  (style) => style.className,
)

// 英語・日本語どちらの名前からでも引ける表
const STYLE_BY_NAME: ReadonlyMap<string, TextStyle> = new Map(
  TEXT_STYLES.flatMap((style) => [
    [style.key, style],
    [style.ja, style],
  ]),
)

export function textStyleByName(name: string): TextStyle | undefined {
  return STYLE_BY_NAME.get(name)
}

const OPEN_CHAR = '{'
const CLOSE_CHAR = '}'

// 開きの記法 `{色名:`。**表にある名前だけ**を拾う — 本文に書いた波括弧
// (`{a: 1}` など) を食わないため。コロンは半角だけ
const OPENER_SOURCE = `\\{(${[...STYLE_BY_NAME.keys()]
  // 長い名前を先に (`{青緑:` を `青` で切らない。コロンまで見るので実害は
  // 無いが、読む人が迷わない並びにしておく)
  .sort((a, b) => b.length - a.length)
  .join('|')}):`

function openerRegExp(): RegExp {
  // lastIndex を持つので、呼ぶたびに作る (共有すると走査が混ざる)
  return new RegExp(OPENER_SOURCE, 'gu')
}

export interface TextStyleOpener {
  // `{` の位置
  start: number
  // `:` の次 (中身の始まり)
  end: number
  // 本文に書いてあった名前 (英語か日本語)
  name: string
  style: TextStyle
}

// 文字列の中の開きを左から返す。閉じがあるかは見ない
// (remark プラグインはノードをまたいで閉じを探すので、開きだけを使う)
export function findTextStyleOpeners(text: string): TextStyleOpener[] {
  const openers: TextStyleOpener[] = []
  for (const m of text.matchAll(openerRegExp())) {
    const style = STYLE_BY_NAME.get(m[1])
    if (style !== undefined) {
      openers.push({ start: m.index, end: m.index + m[0].length, name: m[1], style })
    }
  }
  return openers
}

// 走査が中を見ない範囲 (コード・数式)。from 以上 to 未満
export interface SkipRange {
  from: number
  to: number
}

function skipEndAt(pos: number, skip: readonly SkipRange[]): number | null {
  for (const range of skip) {
    if (pos >= range.from && pos < range.to) {
      return range.to
    }
  }
  return null
}

// 開きの後ろから閉じ `}` を探す。**同じ行の、最初の `}`** が閉じ。
// 先に `{` か改行が来たら閉じ無し (入れ子は作らない・行はまたがない)。
// コードと数式の中の波括弧は数えない
export function findTextStyleCloser(
  text: string,
  from: number,
  skip: readonly SkipRange[] = [],
): number | null {
  let pos = from
  while (pos < text.length) {
    const skipEnd = skipEndAt(pos, skip)
    if (skipEnd !== null) {
      pos = skipEnd
      continue
    }
    const char = text[pos]
    if (char === CLOSE_CHAR) {
      return pos
    }
    if (char === OPEN_CHAR || char === '\n') {
      return null
    }
    pos++
  }
  return null
}

export interface TextStyleSpan {
  // `{` の位置と、`}` の次
  start: number
  end: number
  // 中身の範囲 (記法を除く)
  bodyStart: number
  bodyEnd: number
  name: string
  style: TextStyle
}

// 文字列の中の色・蛍光ペンを左から返す。
//
// skip にはコードと数式の範囲を渡す (編集画面は構文木から取れる)。
// 渡さなければ文字だけで見る — 要約の剥がしはこちらで、数式は呼ぶ側が
// 先に退避してある (memoSummary.ts)
export function findTextStyles(
  text: string,
  skip: readonly SkipRange[] = [],
): TextStyleSpan[] {
  const spans: TextStyleSpan[] = []
  let floor = 0
  for (const opener of findTextStyleOpeners(text)) {
    // 前の色の中に見えた開きは飛ばす (前の色が閉じた所より手前)
    if (opener.start < floor || skipEndAt(opener.start, skip) !== null) {
      continue
    }
    const close = findTextStyleCloser(text, opener.end, skip)
    // 中身が空 (`{red:}`) は記法と見なさない (書きかけを消さない)
    if (close === null || close === opener.end) {
      continue
    }
    spans.push({
      start: opener.start,
      end: close + 1,
      bodyStart: opener.end,
      bodyEnd: close,
      name: opener.name,
      style: opener.style,
    })
    floor = close + 1
  }
  return spans
}

// 記法だけを落として中身を残す。一覧の要約で使う (答え隠しは中身ごと
// 落とすが、色は見た目だけの記法なので文字は残す)。
//
// replacement は記法 (`{red:` と `}`) の跡に置く文字。タグの抽出は空白を置く —
// 閲覧では色の境目がノードの境目になるので、`#抵抗{red:重要}` のタグは
// 「抵抗」で切れ、`文{red:#抵抗}` の `#抵抗` はタグになる。跡を詰めると
// 前後の文字が繋がって、どちらも閲覧と食い違う
export function stripTextStyles(
  text: string,
  skip: readonly SkipRange[] = [],
  replacement = '',
): string {
  const spans = findTextStyles(text, skip)
  if (spans.length === 0) {
    return text
  }
  let out = ''
  let pos = 0
  for (const span of spans) {
    out +=
      text.slice(pos, span.start) +
      replacement +
      text.slice(span.bodyStart, span.bodyEnd) +
      replacement
    pos = span.end
  }
  return out + text.slice(pos)
}
