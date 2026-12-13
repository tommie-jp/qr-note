"use client";

import { PlayBadgeIcon, VideoThumbIcon } from "@/components/icons";
import { useVideoThumb } from "../video/useVideoThumb";

// ▶ の印の大きさ。タイルは 160px 前後あり、行のサムネと同じ 1/3 では
// 絵を隠しすぎる (2026-10-28 指摘)。行の大表示 (96px の 1/3) と同じ見た目の 32px
const TILE_BADGE_SIZE_CLASS = "size-8";

// 画像表示のタイルに置く動画の絵 (docs/117 §8-1)。poster (?thumb=1) を画像の
// タイルと同じ正方形 + contain で見せ、中央に ▶ の印を重ねる。
//
// **常に動くサムネ (アニメ WebP) にする** (docs/72・docs/117 §8-8)。行のサムネ
// (RowThumb) と同じ useVideoThumb。▶ は動くサムネが未生成のときだけ出す。
//
// poster が無い動画 (生成前・失敗) は 404 になるので、ビデオの記号で代える。
// 絵の出し分けと、無い絵を後から作る段取りは useVideoThumb が持つ (RowThumb と共通)
export function VideoTilePoster({ name }: { name: string }) {
  const { src, showIcon, showBadge, handleError } = useVideoThumb(name, {
    isVideo: true,
    animate: true,
  });

  return (
    <span className="relative block aspect-square w-full bg-gray-100">
      {showIcon ? (
        <span className="absolute inset-0 flex items-center justify-center bg-gray-300 text-white">
          <VideoThumbIcon />
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={handleError}
          className="block h-full w-full object-contain"
        />
      )}
      {/* ▶ は動くサムネが未生成で止まった絵のときだけ出す (動いていれば
          動画だと判る。2026-10-28 指示で消した。docs/117 §8-8) */}
      {showBadge && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <PlayBadgeIcon sizeClass={TILE_BADGE_SIZE_CLASS} />
        </span>
      )}
    </span>
  );
}
