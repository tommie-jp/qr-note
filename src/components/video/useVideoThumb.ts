"use client";

// 一覧の動画のサムネに何を出すかを決める (RowThumb・VideoTilePoster が共有する)。
//
//   - 普段は静止 poster。ブラウザで動き出したら動くサムネへ替える (useAnimThumb.ts)
//   - 動くサムネが無い (404) なら静止へ戻し、▶ を重ねる
//   - poster も無い (404) ならビデオの記号にする
//   - **無かった絵は、このブラウザが動画から作ってサーバへ付ける**
//     (lib/video/thumbBackfill.ts・docs/72 §後から作る)。付いたら引き直して出す
//
// 画像のサムネ (isVideo = false) は thumbUrl を出すだけで、ここの仕掛けは働かない

import { useRef, useState } from "react";
import {
  freshThumbAnimUrl,
  freshThumbUrl,
  isThumbAnimSrc,
  thumbAnimUrl,
  thumbUrl,
} from "@/lib/images/memoImages";
import { requestThumbBackfill } from "@/lib/video/thumbBackfill";
import { useAnimThumb } from "./useAnimThumb";

export interface VideoThumbOptions {
  // 動画なら true
  isVideo: boolean;
  // 動くサムネにするか (行の 2 枚目以降は止めておく)
  animate: boolean;
}

export interface VideoThumb {
  // <img> の src
  src: string;
  // poster が無い。絵の代わりにビデオの記号を出す
  showIcon: boolean;
  // 動くサムネが無く、止まった絵を出している。▶ を重ねる
  showBadge: boolean;
  // <img> の onError に渡す
  handleError: (event: React.SyntheticEvent<HTMLImageElement>) => void;
}

export function useVideoThumb(
  name: string,
  { isVideo, animate }: VideoThumbOptions,
): VideoThumb {
  // poster が 404 だったら true
  const [posterFailed, setPosterFailed] = useState(false);
  // 後から作った絵を引き直しているか。未生成の 404 がブラウザに 60 秒残るので、
  // 同じ URL では引き直せない (memoImages.ts の freshThumbUrl)。**落ちた絵だけ**を
  // 引き直す — 生きている絵まで別の URL で取り直すと、同じ絵を 2 度落とす
  const [freshPoster, setFreshPoster] = useState(false);
  const [freshAnim, setFreshAnim] = useState(false);
  // 後から作るのを頼んだか。**頼むのは 1 度だけ** — 引き直した絵がまた落ちた
  // ときにもう一度頼むと、済んだ結果がすぐ返ってきて引き直しが回り続ける
  const asked = useRef(false);
  // どの絵が落ちたか (頼んだ結果が届いたときに読む)
  const missing = useRef({ poster: false, anim: false });
  const { playing, fail, failed, retry } = useAnimThumb(
    isVideo && animate && !posterFailed,
  );

  const askBackfill = () => {
    if (asked.current) {
      return;
    }
    asked.current = true;
    void requestThumbBackfill(name).then((filled) => {
      if (filled?.poster && missing.current.poster) {
        setFreshPoster(true);
        setPosterFailed(false);
      }
      if (filled?.anim && missing.current.anim) {
        setFreshAnim(true);
        retry();
      }
    });
  };

  // 落ちたのが動くサムネ (未生成) なのか poster なのかを分ける。動くサムネなら
  // 静止へ戻すだけで、poster を巻き添えにしてアイコンにしてはいけない。
  //
  // **判定は playing ではなく落ちた URL で行う。** 要求が飛んでいる最中に
  // playing が false に戻ることがあり、その後に届いた動くサムネの 404 を poster の
  // 失敗と取り違えると、生きている poster が灰色のアイコンに化けたまま戻らない
  const handleError = (event: React.SyntheticEvent<HTMLImageElement>) => {
    if (!isVideo) {
      return;
    }
    if (isThumbAnimSrc(event.currentTarget.src)) {
      missing.current = { ...missing.current, anim: true };
      fail();
    } else {
      missing.current = { ...missing.current, poster: true };
      setPosterFailed(true);
    }
    askBackfill();
  };

  const animSrc = freshAnim ? freshThumbAnimUrl(name) : thumbAnimUrl(name);
  const posterSrc = freshPoster ? freshThumbUrl(name) : thumbUrl(name);
  return {
    src: playing ? animSrc : posterSrc,
    showIcon: isVideo && posterFailed,
    showBadge: isVideo && failed,
    handleError,
  };
}
