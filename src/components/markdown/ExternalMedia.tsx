"use client";

import { useCallback, useState } from "react";
import { useVideoLoop } from "@/lib/prefs/videoLoop";
import { SECONDARY_BUTTON_CLASS } from "../ui";

// 外部 URL の画像記法 `![](https://…)` を描く部品 (docs/133-外部メディア表示計画.md §3)。
//
// 自前の添付用の VideoPlayer・AudioPlayer は使わない。あちらは poster を
// `?thumb=1` で取りに行き、共有・保存の釦は自分のオリジンの fetch を前提にしている —
// 外部 URL に当てると、相手のサーバーへ余計な要求が飛び、釦は押しても失敗する。

// 外部 URL へのリンク。読めなかったときの戻り先でもある。
// 参照元を渡さないのは本文のリンク (linkWithTarget) と同じ
export function ExternalLink({ href, label }: { href: string; label?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="break-all">
      {label || href}
    </a>
  );
}

// 読み込みに失敗した印。onError だけでは足りない — サーバー描画の要素が
// 水和 (hydration) より先に失敗すると、React はその error を取り逃す。
// 要素が付いた時点で状態も見て、既に壊れていれば失敗として扱う
//
// 失敗は **src ごと**に覚える。URL を直して保存し直すと、同じ位置の部品が
// 使い回されたまま src だけ変わる — 真偽値で持つと、正しい URL でもリンクのまま残る。
//
// onFail は呼び手への知らせ。形式を試している部品 (ExternalAuto) が、失敗を
// 受けて次の形式に切り替える
export function useLoadFailed<T extends HTMLElement>(
  src: string,
  isBroken: (el: T) => boolean,
  onFail?: () => void,
) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const fail = useCallback(() => {
    setFailedSrc(src);
    onFail?.();
  }, [src, onFail]);
  const ref = useCallback(
    (el: T | null) => {
      if (el !== null && isBroken(el)) {
        fail();
      }
    },
    [isBroken, fail],
  );
  return { failed: failedSrc === src, ref, onError: fail };
}

// SVG は外す。width / height を持たず viewBox だけの SVG は、ブラウザによっては
// 読めていても naturalWidth が 0 になる (Firefox)。SVG の失敗は onError に任せる
const SVG_SRC_RE = /\.svg(?:[?#]|$)/i;

// 読み終えたのに大きさが 0 = 壊れた画像。遅延読み込みでまだ取りに行っていない
// 画像は complete が false なので、ここには掛からない
export function isImageBroken(el: HTMLImageElement): boolean {
  return el.complete && el.naturalWidth === 0 && !SVG_SRC_RE.test(el.currentSrc || el.src);
}

// error だけを見る。networkState の NETWORK_NO_SOURCE は使えない — 読み込みを
// 始める最初の一瞬 (資源選択の手順の頭) にも必ずその値になるので、付いた直後に
// 見ると、読める動画まで失敗と取り違える (E2E で実際に全部リンクになった)
export function isMediaBroken(el: HTMLMediaElement): boolean {
  return el.error !== null;
}

// iPhone の Safari は preload="metadata" でも最初のコマを描かず、黒い枠のままになる。
// 再生位置を 0.001 秒にしておくと、そのコマを取りに行って描く (よく知られた定石)。
// 既に # 付きの URL (再生位置の指定など) は書き手の指定を尊重して触らない
export function withFirstFrame(src: string): string {
  return src.includes("#") ? src : `${src}#t=0.001`;
}

function OpenOriginal({ href }: { href: string }) {
  return (
    <span className="flex items-center gap-2">
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className={SECONDARY_BUTTON_CLASS}
      >
        元を開く
      </a>
    </span>
  );
}

interface ExternalVideoProps {
  src: string;
  label: string;
  width: number | null;
  // 再生前の 1 枚。あれば #t=0.001 の代わりにこれを出す (X の動画は窓口が返す)
  poster?: string | null;
  // 「元を開く」と、読めなかったときのリンクの先。既定は src (X の動画は投稿の URL)
  openHref?: string;
  onLoadFailed?: () => void;
}

// 外部の動画。幅記法 (![|300](…)) は VideoPlayer と同じく上限として効かせる
export function ExternalVideo({
  src,
  label,
  width,
  poster = null,
  openHref = src,
  onLoadFailed,
}: ExternalVideoProps) {
  const { failed, ref, onError } = useLoadFailed(src, isMediaBroken, onLoadFailed);
  // 繰り返し再生は端末の設定に従う (docs/134 §2-3)。釦は置かない — 下に帯が
  // 無く、足すと見た目が変わる。本文の添付動画かビューアの釦で切り替える
  const loop = useVideoLoop();
  if (failed) {
    return <ExternalLink href={openHref} label={label} />;
  }
  return (
    <span className="flex flex-col gap-1">
      {/* 参照元: <video>・<audio> には referrerpolicy の指定が無いので、文書の
          Referrer-Policy (same-origin) で外へは送らない。video.twimg.com は
          よそのサイトの参照元が付くと 403 で断る (docs/133 §9) */}
      <video
        ref={ref}
        controls
        playsInline
        loop={loop}
        preload="metadata"
        src={poster === null ? withFirstFrame(src) : src}
        poster={poster ?? undefined}
        aria-label={label || undefined}
        onError={onError}
        className={width === null ? "w-full max-w-md rounded" : "w-full rounded"}
        style={width === null ? undefined : { maxWidth: width }}
      />
      <OpenOriginal href={openHref} />
    </span>
  );
}

// 外部の音声
export function ExternalAudio({
  src,
  label,
  onLoadFailed,
}: {
  src: string;
  label: string;
  onLoadFailed?: () => void;
}) {
  const { failed, ref, onError } = useLoadFailed(src, isMediaBroken, onLoadFailed);
  if (failed) {
    return <ExternalLink href={src} label={label} />;
  }
  return (
    <span className="flex flex-col gap-1">
      <audio
        ref={ref}
        controls
        preload="metadata"
        src={src}
        aria-label={label || undefined}
        onError={onError}
        className="w-full max-w-md"
      />
      <OpenOriginal href={src} />
    </span>
  );
}
