// 検索 API (GET /api/items) の中身を組み立てる (docs/123 §1-3)。
//
// サーバ描画の頃の lib/search/pageData.ts と同じ材料を引くが、**JSX と
// HTML は作らない**。一覧のプレビュー (buildNotePreviews) と数式 (buildMathTexts)
// は本文から端末で作れるので、端末に任せる (どちらも isomorphic な部品)。
//
// 付属情報 (特性表・進捗・ゴミ箱・新規登録の導線) は 1 ページ目だけに載せる。
// 続きのページは行が足されるだけで、付属情報は変わらない
import 'server-only'
import type { CircuitThumbMap } from '@/lib/circuit/types'
import { loadCircuitThumbs } from '@/lib/circuit/thumbs'
import { registerCodeOf, scanRegisterHref } from '@/lib/external/scanRegister'
import { newItemId } from '@/lib/items/itemId'
import {
  countSearchItems,
  countTaskProgress,
  searchItemProps,
  searchItems,
  searchItemsPage,
  type ItemPropsResult,
  type TaskProgress,
} from '@/lib/items/search'
import { countTrashedItems, countTrashedMatches } from '@/lib/items/trash'
import { startPhases, type PerfPhases } from '@/lib/perf/phase'
import { isPerfLogEnabled } from '@/lib/perf/perfSwitch'
import type { ViewMode } from '@/lib/prefs/viewMode'
import { queryHasTagTerm, queryTracksTaskProgress } from '@/lib/search/rewrite'
import type { Sort } from '@/lib/validation'
import { toItemDto, type ItemDto } from './itemDto'
import type { PageMeta } from '@/lib/route/respond'
import { listHiddenQuery, listScopedQuery } from '@/modules/listScope'

export interface SearchExtras {
  props: ItemPropsResult
  progress: TaskProgress
  trashCount: number
  trashedMatches: number
  registerHref: string | null
  // 一覧から外した予定のうち、検索式に当たる件数 (docs/132)。外していない
  // (式が #予定 に触れている) なら 0
  hiddenCount: number
}

export interface SearchPayload {
  items: ItemDto[]
  circuitThumbs: CircuitThumbMap
  // 1 ページ目だけ。続きのページでは null
  extras: SearchExtras | null
}

export interface SearchInput {
  query: string
  page: number
  // page より大きければ page〜through ページをまとめて返す
  // (1 ページ目からなら累積。続きからなら枠の穴埋め。docs/129 §1)
  through?: number
  sort: Sort
  view: ViewMode
  // いいねを付けたノートを先頭へ寄せるか (docs/136 §2)。口 (api/items) が
  // cookie から読んで渡す。省くと寄せない
  likedFirst?: boolean
}

const EMPTY_PROPS: ItemPropsResult = { rows: [], omitted: 0 }
const EMPTY_PROGRESS: TaskProgress = { done: 0, total: 0 }

export async function loadSearchPayload({
  query,
  page,
  through = 1,
  sort,
  view,
  likedFirst = false,
}: SearchInput): Promise<{
  payload: SearchPayload
  meta: PageMeta
  perf: PerfPhases | null
}> {
  const t = startPhases(isPerfLogEnabled())
  const first = page <= 1
  // 特性表はタグ検索のとき、進捗はチェック状態で絞っているときだけ
  // (pageData.ts と同じ条件。docs/08 §4・docs/60 §2)
  const showProps = first && queryHasTagTerm(query)
  const showProgress = first && queryTracksTaskProgress(query)
  // 一覧は予定を出さない (docs/132)。**DB を引く式はすべて scoped**、表を出すかの
  // 判定と新規登録の導線は検索窓の式 (query) のまま — 足した `!#予定` は
  // 利用者の書いた語ではない
  const scoped = listScopedQuery(query)
  const hiddenQuery = first ? listHiddenQuery(query) : null
  const [result, props, trashCount, progress, hiddenCount] = await Promise.all([
    t.time('検索', () =>
      first && through > 1
        ? searchItems(scoped, through, sort, likedFirst)
        : searchItemsPage(scoped, page, sort, Math.max(page, through), likedFirst),
    ),
    showProps ? t.time('特性', () => searchItemProps(scoped, sort, likedFirst)) : Promise.resolve(EMPTY_PROPS),
    first ? t.time('ゴミ箱', () => countTrashedItems()) : Promise.resolve(0),
    showProgress ? t.time('進捗', () => countTaskProgress(scoped)) : Promise.resolve(EMPTY_PROGRESS),
    hiddenQuery === null ? Promise.resolve(0) : t.time('予定', () => countSearchItems(hiddenQuery)),
  ])

  const extras = first
    ? { ...(await loadEmptyExtras({ query, scoped }, result.total, trashCount)), props, progress, trashCount, hiddenCount }
    : null

  // キャッシュ済みの SVG を引くだけで描画はしない (docs/68)。
  // 画像表示は全部、それ以外は先頭 1 枚
  const circuitThumbs = await t.time('回路', () =>
    loadCircuitThumbs(result.items, view === 'image' ? 'all' : 'first'),
  )

  return {
    payload: { items: result.items.map(toItemDto), circuitThumbs, extras },
    meta: { total: result.total, page: result.page, pageCount: result.pageCount },
    perf: t.done(),
  }
}

// 0 件のときだけ引く 2 つ (pageData.ts と同じ。docs/10 §3・docs/12 §5)。
// 新規登録の導線は検索窓の式から、ゴミ箱の一致は一覧と同じ式 (scoped) から
async function loadEmptyExtras(
  { query, scoped }: { query: string; scoped: string },
  total: number,
  trashCount: number,
): Promise<Pick<SearchExtras, 'trashedMatches' | 'registerHref'>> {
  const registerCode = total === 0 ? registerCodeOf(query) : null
  const registerHref =
    registerCode === null ? null : scanRegisterHref(newItemId(), registerCode)
  const trashedMatches =
    total === 0 && trashCount > 0 ? await countTrashedMatches(scoped) : 0
  return { trashedMatches, registerHref }
}
