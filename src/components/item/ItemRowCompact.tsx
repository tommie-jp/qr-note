import Link from "next/link";
import type { RowSwipe } from "@/components/item/row-actions/SwipeToTrashRow";
import { MaybeSwipeRow } from "./MaybeSwipeRow";
import type { RowParts } from "./rowParts";

interface ItemRowCompactProps {
  parts: RowParts;
  swipe?: RowSwipe;
}

// リスト表示の 1 行 (docs/135)。
//
//   「#番号 タイトル」(+ 右端に日付) の行、その下にタグの行と本文 2 行。
//   右端にサムネ (タグも本文も無ければ 1 行ぶん、あれば 2 行ぶん)。
//
// どれを出すかとサムネの寸法は ItemRow が parts に組んで渡す。
// 枠は ul が持ち区切り線で仕切るので、li は枠を持たない
export function ItemRowCompact({ parts, swipe }: ItemRowCompactProps) {
  const { itemId, name, checkbox, tags, date, preview, footer, thumb } = parts;
  return (
    <MaybeSwipeRow
      itemId={itemId}
      name={name}
      swipe={swipe}
      liked={parts.liked}
      view="compact"
      skipOffscreenClass={parts.skipOffscreenClass}
    >
      {/* relative … タイトルの当たり判定を広げる ::after の基準にする。
          pr-10 … 操作がある行 (swipe あり) は右端に ⋮ が常に居るので、
          サムネと題をその幅 (w-10) だけ左へ寄せる (docs/107 §2) */}
      <div
        className={`relative flex items-baseline gap-3 py-1.5 pl-4 transition-colors ${
          swipe ? "pr-10" : "pr-4"
        } ${parts.tintClass}`}
      >
        {checkbox}
        <div className="min-w-0 flex-1">
          {date ? (
            // 題を詰めて日付を右端に寄せる。日付は削らない (shrink-0)
            <div className="flex items-baseline gap-2">
              {titleLink(parts, "min-w-0 flex-1")}
              {date}
            </div>
          ) : (
            titleLink(parts, "")
          )}
          {tags && <div className="mt-0.5">{tags}</div>}
          {preview && (
            // 行数は CSS で決める (ItemRowCard の本文と同じ理由)
            <p className="mt-0.5 line-clamp-2 text-sm text-gray-500">{preview}</p>
          )}
          {footer}
        </div>
        {thumb}
      </div>
    </MaybeSwipeRow>
  );
}

// 番号と見出しのリンク。extraClass は日付と並べるときの伸び縮み
function titleLink(parts: RowParts, extraClass: string) {
  const { href, selected, checkbox, title } = parts;
  return (
    <Link
      href={href}
      // 先読みしない (docs/118 §5)。/item は動的経路で、先読みで届くのは
      // 待ち画面までしかなく、本文は押したときに取る。それなのに一覧の
      // 行が画面に入るたびに要求が出て (1 検索で 8〜75 本)、iPhone では
      // 押した直後の要求がその後ろに並んで 287ms 待たされていた
      prefetch={false}
      // 検索画面では端末で開く印 (docs/123 §12。lib/client/clientNoteNav.ts)
      data-client-note=""
      // マウスの 2 度押しで編集画面へ送る印 (clientNoteNav.ts の
      // ROW_EDIT_ATTR)。選択モードでは付けない (押すのは選ぶため)
      data-row-edit={checkbox ? undefined : ""}
      // 押した瞬間に読み込み中の器へ題を出す印 (docs/86 §4-18。noteHint.ts)
      data-note-title={parts.hintTitle}
      transitionTypes={["nav-forward"]}
      aria-current={selected ? "page" : undefined}
      className={`block truncate text-sm text-gray-600 ${extraClass} ${parts.linkClass}`}
    >
      {title}
    </Link>
  );
}
