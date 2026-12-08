// 「いいねを上に」の好みを端末に覚える cookie (docs/136-いいね計画.md §2)。
//
// いいねを付けたノートを、一覧のどの並びでも先頭へ寄せるかどうか。
// **並び順 (Sort) とは別に持つ** — 並びの種別に混ぜると種別 × 向き × いいねで
// 値が倍になり、cookie・URL・SQL の全部の経路が膨らむ。前置きの入れ切り
// 1 つなら、どの並びにも同じように掛かる。
//
// **URL には載せない** (並び順との違い)。並び順は「いま何を見ているか」でも
// あるのでページ送りや共有リンクが持ち回すが、こちらは端末ごとの好みだけ。
// サーバが cookie から読んで ORDER BY に足すので、端末側の控えの鍵
// (検索語・並び順・表示) は増えない。切り替えたら一覧の控えを古くする
// (client/invalidate.ts の listOrderChanged)。
//
// 既定は入。切だと、いいねを付けても一覧で何も起きないように見える

export const LIKED_FIRST_COOKIE = 'likedFirst'

// 好みなので、次に自分で変えるまで続く (並び順・表示モードと揃えて 1 年)
export const LIKED_FIRST_COOKIE_MAX_AGE = 60 * 60 * 24 * 365

export const DEFAULT_LIKED_FIRST = true

const OFF = '0'
const ON = '1'

// cookie は利用者が書き換えられる外部入力。**切の綴りだけを切と読み**、
// 無い・知らない値は既定 (入) に倒す
export function parseLikedFirst(value: unknown): boolean {
  return value === OFF ? false : DEFAULT_LIKED_FIRST
}

export function serializeLikedFirst(likedFirst: boolean): string {
  return likedFirst ? ON : OFF
}

// document.cookie の文字列から読む (端末側。オフライン一覧と並び順のメニュー)。
// この cookie は httpOnly にしていない (api/settings/liked-first)
export function readLikedFirstFrom(cookieText: string): boolean {
  const match = /(?:^|;\s*)likedFirst=([^;]*)/.exec(cookieText)
  return parseLikedFirst(match?.[1])
}
