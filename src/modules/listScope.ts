// 一覧の暗黙の絞り (docs/132)。モジュールが「一覧には出さない」と決めたタグを
// core へ渡す登録口 (registry・derivedColumns と並ぶ 3 つ目。eslint で他は禁止)。
//
// registry.tsx と分けてあるのは、あちらが画面の部品を束ねるため。ここは
// サーバの検索 (api/searchPayload.ts) と端末の絞り込み (オフライン一覧) が読むので、
// DB にも React にも触らない純関数だけを置く
import { excludeTagUnlessMentioned, requireTagUnlessMentioned } from '@/lib/search/rewrite'
import { EVENT_TAG } from './calendar/event/eventScope'

// 一覧から外しているもの。label は帯に出す名前 (「予定 (3)」)
export const LIST_HIDDEN = { tag: EVENT_TAG, label: '予定' } as const

// 一覧が実際に引く式。検索窓の式から予定を除く (式が #予定 に触れていれば
// そのまま)。**一覧の集合を引く口は必ずここを通す** — 一覧・特性表・進捗・
// 前後ナビ・オフライン一覧で食い違うと、件数と行が合わなくなる。
// ノートの中の表 (進捗の表・健康グラフ) は通さない (あれは一覧ではない)
export function listScopedQuery(query: string): string {
  return excludeTagUnlessMentioned(query, LIST_HIDDEN.tag)
}

// 一覧から外した分だけを見る式。外していない (式が #予定 に触れている) なら null
export function listHiddenQuery(query: string): string | null {
  const hidden = requireTagUnlessMentioned(query, LIST_HIDDEN.tag)
  return hidden === query ? null : hidden
}
