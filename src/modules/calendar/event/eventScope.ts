// 予定のタグと、カレンダーが引く式 (docs/132)。DB にも React にも触らない
// (サーバの検索・端末の絞り込み・テストのどこからでも読める)
import { requireTagStrictly, requireTagUnlessMentioned } from '@/lib/search/rewrite'

// 予定に付くタグ (正規化済みの名前)。一覧はこのタグを出さず、カレンダーは
// このタグだけを出す
export const EVENT_TAG = '予定'

// カレンダーが実際に引く式。検索窓の式に #予定 を AND する (式が #予定 に
// 触れていればそのまま)。新しい予定に付けるタグもこの式から読む
export function calendarScopedQuery(query: string): string {
  return requireTagUnlessMentioned(query, EVENT_TAG)
}

// **必ず**予定だけに絞った式。MCP (外の AI) が書いた式に使う (docs/138 §4)。
// calendarScopedQuery は式が #予定 に触れていると絞りを足さない (検索窓のための
// 逃げ道) ので、`!#予定` で予定でないノートまで引ける。こちらは逃げ道が無い。
// 括弧で絞りの外へ出ようとする式は null
export function eventOnlyQuery(query: string): string | null {
  return requireTagStrictly(query, EVENT_TAG)
}
