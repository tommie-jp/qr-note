"use client";

import { RepeatIcon } from "@/components/icons";
import { setVideoLoop, useVideoLoop } from "@/lib/prefs/videoLoop";

// 色・形の組。置き場所の地 (本文の白・ビューアの暗い地) で違うので呼ぶ側が渡す。
// ON / OFF の色はクラスを足し合わせず丸ごと差し替える (同種のユーティリティは
// CSS の定義順で勝敗が決まり、並べると意図した色にならない。ui.ts の
// STATE_TOGGLE_CLASS の注記)
export interface VideoLoopButtonSkin {
  base: string;
  on: string;
  off: string;
}

// 動画の「繰り返し再生」の切り替え (docs/134-動画リピート計画.md §2-3)。
// 設定は端末で 1 つ (prefs/videoLoop.ts) なので、押すと開いているすべての
// 動画に効く。状態は aria-pressed と色で出す。
// ビューアの覆いは「押すと閉じる / 一時停止」なので、押しても覆いへ伝えない
export function VideoLoopButton({ skin }: { skin: VideoLoopButtonSkin }) {
  const loop = useVideoLoop();
  const label = "繰り返し再生";
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={loop}
      title={loop ? `${label} (オン)` : `${label} (オフ)`}
      onClick={(e) => {
        e.stopPropagation();
        setVideoLoop(!loop);
      }}
      className={`${skin.base} ${loop ? skin.on : skin.off}`}
    >
      <RepeatIcon />
    </button>
  );
}
