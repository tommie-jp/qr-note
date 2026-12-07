"use client";

import { useSearchParams } from "next/navigation";
import { ItemListNav } from "@/components/item/ItemListNav";
import { neighborsCache } from "@/lib/client/noteStore";
import type { Sort } from "@/lib/validation";
import { activeResultView } from "@/modules/registry";

// 一覧の中の前後 (docs/60 §4)。前後は GET /api/items/:id/neighbors から。
// 一覧の文脈 (検索語) が無ければ出さない (ItemListNavSection と同じ)
//
// **前後を引く式は、いま出している表示が引く式** (docs/132)。カレンダーから
// 開いたノートは「検索窓の式 + #予定」の中を歩く — 素の式で引くと、サーバは
// 一覧の集合 (予定を除く) を歩かせるので、予定を開いているのに予定でない
// ノートへ飛ぶ。リンクに載せるのは検索窓の式のまま (検索窓を書き換えない)
export function NoteNav({ itemId, query, sort }: { itemId: string; query: string; sort: Sort }) {
  const params = useSearchParams();
  const scoped = query ? (activeResultView(params)?.scopeQuery?.(query) ?? query) : "";
  const entry = neighborsCache.useEntry(scoped ? { itemId, query: scoped, sort } : null);
  if (!query || entry?.value === undefined) {
    return null;
  }
  return <ItemListNav prev={entry.value.prev} next={entry.value.next} query={query} sort={sort} />;
}
