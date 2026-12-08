import Link from "next/link";
import type { RowSwipe } from "@/components/item/row-actions/SwipeToTrashRow";
import { CARD_FRAME_CLASS } from "@/lib/items/itemRowDecor";
import { MaybeSwipeRow } from "./MaybeSwipeRow";
import type { RowParts } from "./rowParts";

interface ItemRowCardProps {
  parts: RowParts;
  swipe?: RowSwipe;
}

// グリッド表示の 1 枚 (docs/135)。番号と見出し (+ 日付) + タグ + 本文 3 行 +
// 大きめのサムネ。どれを出すかは ItemRow が parts に組んで渡す。
// 枠と地色は各カードが持つ (CARD_FRAME_CLASS)
export function ItemRowCard({ parts, swipe }: ItemRowCardProps) {
  const { itemId, name, checkbox, tags, date, preview, footer, thumb } = parts;
  return (
    <MaybeSwipeRow
      itemId={itemId}
      name={name}
      swipe={swipe}
      liked={parts.liked}
      view="card"
      frameClassName={CARD_FRAME_CLASS}
      skipOffscreenClass={parts.skipOffscreenClass}
    >
      {/* relative … タイトルの当たり判定を広げる ::after の基準にする。
          h-full … グリッドで伸ばされた分を中身にも渡し、隣とサムネの高さを揃える */}
      <div
        className={`relative flex h-full gap-3 px-4 py-3 transition-colors ${parts.tintClass}`}
      >
        {checkbox}
        {/* pr-8 … 操作があるカードは右上に ⋮ が居る (高さ 36px で、題の下の
            タグの行まで届く)。サムネが無いと題・タグ・本文が右端まで伸びて
            ⋮ の下に潜るので、列ごと空ける (docs/107 §2)。サムネがあれば ⋮ は
            サムネの角に重なる (白い地を敷いてある) ので空けない — 空けると
            狭いカードで題が無駄に短く切れる */}
        <div
          className={`flex min-w-0 flex-1 flex-col ${swipe && !thumb ? "pr-8" : ""}`}
        >
          <div className="flex items-baseline gap-2">
            {cardTitleLink(parts)}
            {date}
          </div>
          {/* タグが無くても行の高さは取る。隣のカードと本文の始まる位置が
              揃わないと、並べたときに行がガタつく。項目の「タグ」が切れて
              いれば行ごと出さない (どのカードも揃って無い) */}
          {parts.hasTagLine && <div className="mt-0.5 min-h-4">{tags}</div>}
          {preview && (
            // 行数は CSS で決める。Markdown 上の 1 行は折り返して 2 行にも
            // なるため、抽出側で数えても画面の行数とは一致しない
            <p className="mt-1 line-clamp-3 text-sm text-gray-500">{preview}</p>
          )}
          {footer}
        </div>
        {thumb}
      </div>
    </MaybeSwipeRow>
  );
}

// 番号と見出しのリンク
function cardTitleLink(parts: RowParts) {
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
      // min-w-0 flex-1 … 題を詰めて日付 (あれば) を右端に寄せる
      className={`min-w-0 flex-1 truncate text-sm text-gray-600 ${parts.linkClass}`}
    >
      {title}
    </Link>
  );
}
