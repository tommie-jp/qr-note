import { LikeIcon } from "@/components/icons";
import { PressTip } from "@/components/item/row-actions/PressTip";
import { STATE_TOGGLE_CLASS } from "@/components/ui";

interface LikeToggleProps {
  itemId: string;
  // いいねを付けた日時 (null = なし)。値そのものは出さず、状態の判定だけに使う
  likedAt: Date | null;
  setLikedAction: (formData: FormData) => void | Promise<void>;
}

// いいねのトグル (docs/136-いいね計画.md §4)。公開・オフラインの印と並べて
// 見出し行に置く、アイコンだけの正方形 (docs/82 §6)。
//
// **いまの状態を出す**ボタン (PublicToggle と同じ)。状態は絵 (線だけ / 塗った
// ハート) と色で言い、読み上げには aria-pressed で渡す。
//
// 確認は挟まない。押し間違えても、もう一度押せば元に戻る (本文も更新日時も
// 動かない)。色は赤系 — 公開の緑・オフラインの青と紛れさせない。
//
// フォームが送るのは「望む状態」であって「裏返せ」ではない (二重送信や
// 戻るボタンで逆に倒れない)
export function LikeToggle({ itemId, likedAt, setLikedAction }: LikeToggleProps) {
  const liked = likedAt !== null;

  const colorClass = liked
    ? "border-rose-300 bg-rose-50 text-rose-600 hover:bg-rose-100"
    : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100";

  const hint = liked
    ? "いいね済み — 押すと外す"
    : "いいねを付ける（検索一覧の上位に出ます）";

  return (
    <form action={setLikedAction}>
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="liked" value={liked ? "0" : "1"} />
      <PressTip label={hint}>
        <button
          type="submit"
          aria-label="いいね"
          aria-pressed={liked}
          className={`${STATE_TOGGLE_CLASS} ${colorClass}`}
        >
          <LikeIcon liked={liked} />
        </button>
      </PressTip>
    </form>
  );
}
