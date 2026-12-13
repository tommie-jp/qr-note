"use client";

import { useMemo, useState } from "react";
import { TagList } from "@/components/tags/TagList";
import { COMPACT_INPUT_CLASS } from "@/components/ui";
import { tagsCache } from "@/lib/client/listStore";
import { filterTagCounts } from "@/lib/search/tagMatch";

// タグ一覧の画面 (docs/06-タグ計画.md §8)。タグそのものを探す場所 —
// 検索窓の補完は 8 件まで、フォルダーペインは 3 ペインのときだけで件数の
// 少ないタグを載せないので、全部を眺めて絞り込める画面を別に持つ。
//
// 材料は検索窓の補完と同じ GET /api/tags の控え (件数の多い順)。絞り込みは
// 端末の中だけで済むので、打つたびにサーバへは行かない
export function TagListScreen() {
  const entry = tagsCache.useEntry("all");
  const tags = entry?.value;
  const [text, setText] = useState("");
  const shown = useMemo(() => (tags ? filterTagCounts(text, tags) : []), [text, tags]);

  return (
    <div className="space-y-3">
      {/* type="search" … iOS のキーボードの決定キーが「検索」になり、消す × も出る。
          text-base (16px) は下げない — iOS Safari は 16px 未満の入力欄で画面を拡大する */}
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="タグを絞り込む"
        aria-label="タグを絞り込む"
        autoComplete="off"
        autoCapitalize="none"
        enterKeyHint="search"
        className={`${COMPACT_INPUT_CLASS} w-full text-base`}
      />
      {tags ? (
        <TagList tags={shown} total={tags.length} />
      ) : entry?.error ? (
        <p role="alert" className="text-red-700">
          タグを読み込めませんでした。再読み込みしてください。
        </p>
      ) : (
        <p className="text-gray-500">読み込み中…</p>
      )}
    </div>
  );
}
