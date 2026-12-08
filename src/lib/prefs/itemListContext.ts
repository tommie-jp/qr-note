import { listScopedQuery } from '@/modules/listScope'
import { cookies } from 'next/headers'
import { findListNeighbors } from '@/lib/items/read'
import { LIKED_FIRST_COOKIE, parseLikedFirst } from '@/lib/prefs/likedFirst'
import { SORT_COOKIE, resolveSort } from '@/lib/prefs/sortMode'
import type { Sort } from '@/lib/validation'

export interface ItemListContext {
  query: string
  sort: Sort
  neighbors: { prev: string | null; next: string | null }
}

// /item を開いたときの「一覧の文脈」(q / sort / 前後) の解決
// (docs/60-学習進捗計画.md §4)。全画面 (item/[itemId]/page.tsx) と横取り
// プレビュー ((search)/@detail) が**同じ規則を共有する**ための 1 か所
// (どちらも components/item/ItemDetail.tsx から呼ぶ) —
// 別々に育つと、同じ URL なのにペインと全画面で「次」が違うノートを指す。
//
// - `?q=a&q=b` と同じ名前を 2 回書いた URL では配列で届くので先頭を採る。
//   落として素の URL 扱いにすると「一覧から来たのにナビが無い」になる
// - 並び順は resolveSort (URL → cookie → 既定)。cookie だけを見ると
//   `?sort=` 付きの共有リンクから入ったときに一覧と順序が食い違う
// - 検索状態を持って来ていない (QR シールから直接開いた) ときは前後を引かない
//
// 検索語と並び順 (resolveListParams) と、前後の検索 (findItemNeighbors) を
// 分けてある (docs/86 §4-18)。前者は cookie を読むだけで、「全画面で開く」の
// 行き先や「閉じる」の戻り先に要る。後者は検索を 1 回流すので、ノートの枠を
// 待たせないよう Suspense の中で後から引く (ItemListNavSection)
export interface ListParams {
  query: string
  sort: Sort
  // いいねを付けたノートを先頭へ寄せるか (docs/136 §2)。一覧 (api/items) と
  // 同じ cookie を読む — 食い違うと「次」が一覧の隣ではないノートを指す
  likedFirst: boolean
}

export async function resolveListParams(
  q: string | string[] | undefined,
  sortParam: string | string[] | undefined,
): Promise<ListParams> {
  const query = (Array.isArray(q) ? (q[0] ?? '') : (q ?? '')).trim()
  // resolveSort は unknown を受けて parseSort で畳むので、配列はそのまま
  // 渡してよい (知らない値として既定へ倒れる)
  const cookieStore = await cookies()
  const sort = resolveSort(sortParam, cookieStore.get(SORT_COOKIE)?.value)
  const likedFirst = parseLikedFirst(cookieStore.get(LIKED_FIRST_COOKIE)?.value)
  return { query, sort, likedFirst }
}

export async function findItemNeighbors(
  itemId: string,
  { query, sort, likedFirst }: ListParams,
): Promise<ItemListContext['neighbors']> {
  // 一覧と同じ集合を歩く (予定を除く。docs/132)。カレンダーから開いたノートは
  // 端末が #予定 を足した式を送ってくるので、ここでは書き換わらない (NoteNav)
  return query ? findListNeighbors(listScopedQuery(query), sort, itemId, likedFirst) : { prev: null, next: null }
}
