"use client";

import { setItemLiked } from "@/lib/client/actions";
import { LikeIcon } from "../../icons";
import type { RowAction } from "./RowActions";

// 行の ⋯ メニューの「いいね」/「いいねを外す」(docs/136-いいね計画.md §4)。
//
// 近道 (quick) にはしない — PC のホバーの列は編集とゴミ箱の 2 つで、
// 増やすとサムネを覆う帯が伸びる (RowAction の quick の注)。
//
// 送った後は控えが古くなり (noteWritten)、一覧が取り直されて行の印と位置が
// 変わる。失敗は握りつぶさず記録に残す (行は元のままなので、押し直せる)
export function likeRowAction(itemId: string, liked: boolean): RowAction {
  return {
    key: "like",
    label: liked ? "いいねを外す" : "いいね",
    icon: <LikeIcon liked={liked} />,
    onSelect: () => {
      setItemLiked(itemId, !liked).catch((error: unknown) => {
        console.warn(`いいねを切り替えられませんでした (${itemId})`, error);
      });
    },
  };
}
