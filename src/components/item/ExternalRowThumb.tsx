"use client";

import Link from "next/link";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { PlayBadgeIcon, VideoThumbIcon } from "@/components/icons";
import { useImageViewer } from "@/components/imageviewer/ImageViewerProvider";
import { ViewerImageButton } from "@/components/imageviewer/ViewerImageButton";
import { loadXPost } from "@/components/markdown/xPostClient";
import {
  isImageBroken,
  isMediaBroken,
  useLoadFailed,
  withFirstFrame,
} from "@/components/markdown/ExternalMedia";
import { hasImageExtension } from "@/lib/images/externalSrc";
import { xImageThumbUrl, type ExternalThumbInfo } from "@/lib/images/externalThumbs";
import { xPostRef } from "@/lib/external/xPostUrl";

// 一覧の行のサムネのうち、本文に包んだ外部の画像・動画の 1 枚
// (docs/133-外部メディア表示計画.md §10)。
//
// 自前の添付 (RowThumb) は保存時に作った縮小版を配れるが、外部の物はサーバーが
// 取りに行かない (任意の URL を叩く踏み台にしない) ので縮小版が無い。そこで:
//
//   画像 … 元の画像をそのまま縮めて出す (遅延読み込み)
//   動画 … 画面に近づいてから <video> を置き、最初のコマを出す
//   X    … 画面に近づいてから投稿の実体をサーバーに引かせ、X の縮小画像 (240px) を出す
//   拡張子の無い URL … まず画像として読み、読めなければ動画として試す (本文の ExternalAuto と同じ順)
//
// 押したとき (docs/133 §11):
//   再生できる動画 (動画の URL・X の動画・動画と判った拡張子の無い URL)
//     … ビューアが開いて自動で再生する (自前の動画のサムネと同じ。前後送り・
//       スライドショーにも並ぶ)
//   それ以外 (画像・X の写真・まだ判らない物) … ノートが開く
// サムネの帯は行のリンクの膜より上にあるので、どちらも自分で釦・リンクにする。
// 読めなかったら灰色の地に記号を出す (壊れた画像の印を一覧に残さない)

// 押した先。選択モード中は null (行のどこを押しても選択にするので釦にしない)
export interface ExternalThumbOpener {
  itemId: string;
  href: string;
}

interface ExternalRowThumbProps {
  thumb: ExternalThumbInfo;
  sizePx: number;
  sizeClass: string;
  opener: ExternalThumbOpener | null;
}

// 再生できる動画の URL が判ったら知らせる
type OnPlayable = (src: string) => void;

// 画面からこれだけ手前で <video> を置く・X の投稿を引く。一覧を開いた瞬間に、
// 画面の外の動画や投稿まで一斉に取りに行かないため
const NEAR_ROOT_MARGIN = "200px";

export function ExternalRowThumb({ thumb, sizePx, sizeClass, opener }: ExternalRowThumbProps) {
  // 読んでみて動画と判った物 (X の動画・拡張子の無い URL)。どのサムネの話かと組で持つ
  const [found, setFound] = useState<{ thumbUrl: string; src: string } | null>(null);
  const onPlayable = useCallback((src: string) => setFound({ thumbUrl: thumb.url, src }), [thumb.url]);
  const playableSrc =
    thumb.media === "video" ? thumb.url : found?.thumbUrl === thumb.url ? found.src : null;
  return (
    <ThumbOpener opener={opener} playableSrc={playableSrc}>
      <span
        className={`relative ${sizeClass} shrink-0 self-center overflow-hidden rounded bg-gray-100`}
      >
        {thumb.media === "image" && (
          <ThumbImageOrVideo
            url={thumb.url}
            sizePx={sizePx}
            sizeClass={sizeClass}
            onPlayable={onPlayable}
          />
        )}
        {thumb.media === "video" && <ThumbVideo url={thumb.url} sizeClass={sizeClass} />}
        {thumb.media === "x" && (
          <ThumbXPost url={thumb.url} sizePx={sizePx} sizeClass={sizeClass} onPlayable={onPlayable} />
        )}
      </span>
    </ThumbOpener>
  );
}

// 動画はビューアで再生する釦、それ以外はノートへのリンクにする。
// ビューアの無い所 (オフライン一覧など) では動画もノートを開く
function ThumbOpener({
  opener,
  playableSrc,
  children,
}: {
  opener: ExternalThumbOpener | null;
  playableSrc: string | null;
  children: ReactNode;
}) {
  const viewer = useImageViewer();
  if (opener === null) {
    return children;
  }
  if (playableSrc !== null && viewer !== null) {
    return (
      <ViewerImageButton
        target={{ itemId: opener.itemId, name: playableSrc, href: opener.href }}
        className="shrink-0 rounded"
      >
        {children}
      </ViewerImageButton>
    );
  }
  return (
    <Link
      href={opener.href}
      prefetch={false}
      data-client-note=""
      tabIndex={-1}
      aria-hidden
      className="flex shrink-0 rounded"
    >
      {children}
    </Link>
  );
}

// 拡張子の無い URL は、画像として読めなかったら動画として試す
function ThumbImageOrVideo({
  url,
  sizePx,
  sizeClass,
  onPlayable,
}: {
  url: string;
  sizePx: number;
  sizeClass: string;
  onPlayable: OnPlayable;
}) {
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const canBeVideo = !hasImageExtension(url);
  const onFail = useCallback(() => {
    if (canBeVideo) {
      setVideoUrl(url);
      onPlayable(url);
    }
  }, [canBeVideo, url, onPlayable]);
  if (videoUrl === url) {
    return <ThumbVideo url={url} sizeClass={sizeClass} />;
  }
  return <ThumbImage url={url} sizePx={sizePx} sizeClass={sizeClass} onFail={onFail} />;
}

function ThumbImage({
  url,
  sizePx,
  sizeClass,
  isVideo = false,
  onFail,
}: {
  url: string;
  sizePx: number;
  sizeClass: string;
  isVideo?: boolean;
  onFail?: () => void;
}) {
  // 水和の前に失敗した画像は onError が来ないので、ref で付いた時にも見る
  const { failed, ref, onError } = useLoadFailed<HTMLImageElement>(url, isImageBroken, onFail);
  if (failed) {
    return <Fallback isVideo={isVideo} />;
  }
  return (
    <>
      {/* 外部の画像。参照元は送らない (本文の閲覧と同じ)。alt="" … 装飾 */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={ref}
        src={url}
        alt=""
        width={sizePx}
        height={sizePx}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={onError}
        className={`${sizeClass} block object-cover`}
      />
      {isVideo && <PlayBadge />}
    </>
  );
}

// 画面に近づいたか。一度近づいたら戻さない (スクロールで外れても <video> を外さない)
function useNearViewport<T extends Element>() {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (el === null || near) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: NEAR_ROOT_MARGIN },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [near]);
  return { ref, near };
}

function ThumbVideo({ url, sizeClass }: { url: string; sizeClass: string }) {
  const { ref, near } = useNearViewport<HTMLSpanElement>();
  const { failed, ref: videoRef, onError } = useLoadFailed<HTMLVideoElement>(url, isMediaBroken);
  if (failed) {
    return <Fallback isVideo />;
  }
  return (
    <span ref={ref} className="block">
      {near && (
        // muted・playsInline … iPhone で勝手に全画面にしない。controls は付けない
        // (押したら行のノートが開く)。最初のコマは #t=0.001 で出す (ExternalVideo と同じ)
        <video
          ref={videoRef}
          src={withFirstFrame(url)}
          muted
          playsInline
          preload="metadata"
          aria-hidden
          tabIndex={-1}
          onError={onError}
          className={`${sizeClass} pointer-events-none block object-cover`}
        />
      )}
      <PlayBadge />
    </span>
  );
}

// 画面に近づくまで投稿を引かない。X の投稿が並ぶノートが一覧に多いと、
// 開いた瞬間に全部の問い合わせが走り、サーバーから X へ一斉に飛ぶため
function ThumbXPost(props: {
  url: string;
  sizePx: number;
  sizeClass: string;
  onPlayable: OnPlayable;
}) {
  const { ref, near } = useNearViewport<HTMLSpanElement>();
  return (
    <span ref={ref} className="block">
      {near && <ThumbXPostLoaded {...props} />}
    </span>
  );
}

function ThumbXPostLoaded({
  url,
  sizePx,
  sizeClass,
  onPlayable,
}: {
  url: string;
  sizePx: number;
  sizeClass: string;
  onPlayable: OnPlayable;
}) {
  const postRef = xPostRef(url);
  const id = postRef?.id ?? null;
  const [loaded, setLoaded] = useState<{ id: string; image: string | null; isVideo: boolean } | null>(
    null,
  );
  useEffect(() => {
    if (id === null) {
      return;
    }
    let alive = true;
    void loadXPost(id).then((media) => {
      const item = media?.[(postRef?.index ?? 1) - 1] ?? null;
      if (alive) {
        // 動画は最初の 1 枚 (poster)、写真はその画像。どちらも X の縮小版にする
        const image = item === null ? null : item.kind === "video" ? item.poster : item.url;
        setLoaded({ id, image, isVideo: item?.kind === "video" });
        // 動画なら mp4 (video.twimg.com) をビューアで再生できる
        if (item?.kind === "video") {
          onPlayable(item.url);
        }
      }
    });
    return () => {
      alive = false;
    };
  }, [id, postRef?.index, onPlayable]);
  if (loaded === null || loaded.id !== id) {
    return null;
  }
  if (loaded.image === null) {
    return <Fallback isVideo={loaded.isVideo} />;
  }
  return (
    <ThumbImage
      url={xImageThumbUrl(loaded.image)}
      sizePx={sizePx}
      sizeClass={sizeClass}
      isVideo={loaded.isVideo}
    />
  );
}

function PlayBadge() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 flex items-center justify-center"
    >
      <PlayBadgeIcon />
    </span>
  );
}

// 読めなかった外部の物。動画はビデオの記号、画像は空の地 (RowThumb の VideoFallback と同じ見た目)
function Fallback({ isVideo }: { isVideo: boolean }) {
  return (
    <span
      aria-label={isVideo ? "動画" : "画像"}
      className="absolute inset-0 flex items-center justify-center text-gray-400"
    >
      {isVideo && <VideoThumbIcon />}
    </span>
  );
}
