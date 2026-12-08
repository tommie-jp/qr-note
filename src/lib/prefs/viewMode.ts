// 検索結果の表示モード (docs/134-表示モードの組み替え計画.md。もとは docs/23 §1)。
//
// **レイアウトだけを持つ。** 行に何を出すか (画像・日付・タグ・本文) は
// 別の cookie (src/lib/prefs/listDisplay.ts の fields) が持つ。
//
//   list  (リスト) … 1 カラム。1 ノート 1 ブロックを縦に並べる。
//                    行の高さは出す項目で決まる。
//   grid  (グリッド) … 枠付きのカードを格子に敷く。カラム数は画面幅が決める
//                    (スマホ 1 列 / PC 2 列以上)。
//   image (画像) … 本文に貼られた画像だけを masonry で敷き詰める
//                  (docs/32-画像表示モード計画.md)。写真からノートを探す入口。
//
// 以前は 小 (compact)・中 (medium)・大 (card)・画像 の 4 つで、レイアウトと
// 出す項目が 1 つの値に混ざっていた。旧値の cookie は parseViewMode が
// 新しいレイアウトへ読み替える (出す項目の読み替えは listDisplay.ts)。
//
// **URL ではなく cookie に持つ**。ページ番号は「何を見ているか」なので URL が正
// (docs/11-アプリ的UIUX計画.md §3) だが、表示モードは「どう見たいか」という
// 端末ごとの好みで、検索状態ではない。URL だけに置くと:
//   - 共有したリンクに自分の好みが漏れ、相手の好みを上書きしてしまう
//   - スキャンやタグリンクで入るたびに既定へ戻る
//   - buildSearchUrl の呼び出し全部に引数が増える
// cookie ならサーバコンポーネントが描画前に読めるので、初回描画から正しい
// レイアウトで出る (localStorage だと一度描いてから跳ねる)。
//
// **並び順 (sort) も後から cookie を併用するようになった** (src/lib/prefs/sortMode.ts)。
// 当初は「並び順は何を見ているか」として URL 一本だったが、上の 2 つ目の理由
// (入るたびに既定へ戻る) が実際に起きたため。あちらは URL があればそちらを
// 優先する二段構えで、ここ (表示モード) は cookie だけ — 表示モードは
// 共有リンクで指定したいものではないので、URL に出す理由がない。

export type ViewMode = 'list' | 'grid' | 'image'

// 行を描くレイアウト (画像表示は行を持たない)
export type RowLayout = Exclude<ViewMode, 'image'>

// 旧い 4 値 (docs/134 §2)。cookie に残っている端末のために読むだけ
export type LegacyViewMode = 'compact' | 'medium' | 'card'

const LEGACY_LAYOUT: Readonly<Record<LegacyViewMode, RowLayout>> = {
  compact: 'list',
  medium: 'list',
  card: 'grid',
}

export function isLegacyViewMode(value: unknown): value is LegacyViewMode {
  return typeof value === 'string' && Object.hasOwn(LEGACY_LAYOUT, value)
}

export const VIEW_MODE_COOKIE = 'view'

// 未設定・不正値のときの既定。今までの既定 (小) と同じリストにして、
// 何もしていない人の画面を変えない。
// satisfies … 型注釈だと 'list' が ViewMode に広がり、RowLayout しか受けない
// 所の既定値に使えなくなる。リテラル型のまま整合だけ検査する
export const DEFAULT_VIEW_MODE = 'list' satisfies ViewMode

// 妥当なモードをすべて並べた表。**この並びがそのまま UI の順になる** —
// 下部バーの短いタップの循環 (リスト → グリッド → 画像) と長押しメニューの上下を、
// どちらも cycleOf でここから作る (SORTS と lib/prefs/sortDirection.ts の関係と同じ)。
export const VIEW_MODES: readonly ViewMode[] = ['list', 'grid', 'image']

// cookie は利用者が自由に書き換えられる外部入力なので、素通しせず畳む
// (parseSort と同じ流儀)。旧値 (小・中・大) は新しいレイアウトへ読み替える
export function parseViewMode(value: unknown): ViewMode {
  if (VIEW_MODES.includes(value as ViewMode)) {
    return value as ViewMode
  }
  return isLegacyViewMode(value) ? LEGACY_LAYOUT[value] : DEFAULT_VIEW_MODE
}

// サーバから一覧を引くときの表示モード。サーバの応答が変わるのは画像表示か
// どうか (回路図サムネを全部引くか先頭 1 枚か) だけなので、リストとグリッドは
// 同じ値に畳む — 一覧の控え (listStore) の鍵に使い、リスト ↔ グリッドの
// 切替で同じ一覧を取り直さない
export function fetchViewOf(view: ViewMode): 'list' | 'image' {
  return view === 'image' ? 'image' : 'list'
}

// cookie の寿命 (秒)。1 年。好みなので、次に自分で変えるまで続くのが期待どおり。
export const VIEW_MODE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365
