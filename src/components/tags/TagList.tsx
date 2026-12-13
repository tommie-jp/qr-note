import Link from "next/link";
import type { TagCount } from "@/lib/items/read";
import { tagSearchHref } from "@/lib/markdown/tags/tags";

// タグ 1 つの押せる札。押した先は検索窓に `#タグ` を打ったのと同じ検索
// (フォルダーペインの行と同じ tagSearchHref。履歴の記録は RecordTagSearch が拾う)。
// min-h-9 … 指で狙える高さ。札が並ぶ画面なので 44px までは取らない
const TAG_CHIP_CLASS =
  "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3 text-sm text-gray-700 transition-colors hover:bg-gray-100 active:bg-gray-200";

interface TagListProps {
  // 絞り込んだ後のタグ (並びは呼ぶ側が決める)
  tags: readonly TagCount[];
  // 絞り込む前の総数。「12 / 1581 件」の分母
  total: number;
}

// タグ一覧の中身 (件数の行と札の並び)。state を持たない — 絞り込みの入力は
// TagListScreen が持ち、ここは渡された物を描くだけ
export function TagList({ tags, total }: TagListProps) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-gray-500" aria-live="polite">
        {tags.length === total ? `${total} 件` : `${tags.length} / ${total} 件`}
      </p>
      {tags.length === 0 ? (
        <p className="text-gray-600">
          {total === 0 ? "タグはまだありません。" : "一致するタグがありません。"}
        </p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <li key={t.tag} className="max-w-full">
              {/* 先読みしない。タグは千を超えることがあり、どれも検索への
                  リンクなので押したときに取れば足りる (FolderPane と同じ判断) */}
              <Link href={tagSearchHref(t.tag)} prefetch={false} className={TAG_CHIP_CLASS}>
                <span className="truncate">#{t.tag}</span>
                <span className="shrink-0 text-xs text-gray-400">{t.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
