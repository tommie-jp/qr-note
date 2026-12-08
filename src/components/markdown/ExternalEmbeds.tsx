"use client";

import { useEffect, useMemo, useState } from "react";
import { openEnvelope } from "@/lib/api/envelope";
import type { XPostMedia, XPostRef } from "@/lib/external/xPostUrl";
import { ExternalAudio, ExternalLink, ExternalVideo } from "./ExternalMedia";
import { ZoomableImage } from "./ZoomableImage";

// 拡張子で形式が決まらない外部 URL を描く部品 (docs/133-外部メディア表示計画.md §9)。

// --- 形式を試す (拡張子の無い URL) ---

// 試す順。画像がいちばん多いので先に試す。<video> は音声だけのファイルも
// 読めるので、音声の段まで下りるのは動画としても読めなかった物だけ (保険)
const PROBE_ORDER = ["image", "video", "audio", "link"] as const;
type ProbeStage = (typeof PROBE_ORDER)[number];

function nextStage(stage: ProbeStage): ProbeStage {
  return PROBE_ORDER[PROBE_ORDER.indexOf(stage) + 1] ?? "link";
}

// 拡張子の無い外部 URL を、ブラウザに実際に読ませて形式を決める。
// 画像として読めなければ動画、動画でもなければ音声、どれでもなければリンク。
// 判定は中身のバイト列を見るブラウザに任せる — サーバーが URL を取りに行くと
// 任意の URL を叩く踏み台 (SSRF) になるので、サーバーは関わらない
export function ExternalAuto({
  src,
  label,
  width,
}: {
  src: string;
  label: string;
  width: number | null;
}) {
  // 段は **src と組で**持つ。URL を直して保存し直すと同じ位置の部品が使い回される
  // ので、段だけ持つと直した URL でもリンクのまま残る (useLoadFailed と同じ事情)
  const [probe, setProbe] = useState<{ src: string; stage: ProbeStage }>({
    src,
    stage: "image",
  });
  const stage = probe.src === src ? probe.stage : "image";
  // 失敗の知らせは段ごとに分け、**その段にいるときだけ**進める。1 回の失敗が
  // 2 回知らされる (付いた時点の判定と error の事件、StrictMode の付け直し) ことが
  // あり、無条件に進めると動画の段を飛ばしてしまう
  const failedAt = useMemo(() => {
    const advance = (from: ProbeStage) => () =>
      setProbe((current) => {
        const at = current.src === src ? current.stage : "image";
        return at === from ? { src, stage: nextStage(from) } : current;
      });
    return { image: advance("image"), video: advance("video"), audio: advance("audio") };
  }, [src]);
  if (stage === "image") {
    return (
      <ZoomableImage
        src={src}
        alt={label}
        width={width ?? undefined}
        onLoadFailed={failedAt.image}
      />
    );
  }
  if (stage === "video") {
    return (
      <ExternalVideo src={src} label={label} width={width} onLoadFailed={failedAt.video} />
    );
  }
  if (stage === "audio") {
    return <ExternalAudio src={src} label={label} onLoadFailed={failedAt.audio} />;
  }
  return <ExternalLink href={src} label={label} />;
}

// --- X の投稿 ---

// 投稿の中の画像・動画。描けない項目は null (位置を保つ。/video/2 の 2 がこの添字)
type XPostMediaList = readonly (XPostMedia | null)[];

type XPostState =
  | { status: "loading" }
  | { status: "ready"; media: XPostMediaList }
  | { status: "failed" };

// 投稿ごとの引き結果。同じ投稿を貼った複数の記法や、描き直しのたびに引かない。
// サーバーの控えと同じく 1 時間・100 件まで — 開きっぱなしの PWA で育ち続けず、
// 古い mp4 の URL を使い続けないため
const X_POST_CACHE_TTL_MS = 60 * 60 * 1000;
const X_POST_CACHE_MAX = 100;
const xPostRequests = new Map<string, { at: number; request: Promise<XPostMediaList | null> }>();

function isXPostMedia(value: unknown): value is XPostMedia {
  const media = value as Partial<XPostMedia> | null;
  return (
    typeof media === "object" &&
    media !== null &&
    (media.kind === "video" || media.kind === "image") &&
    typeof media.url === "string" &&
    (media.poster === null || typeof media.poster === "string")
  );
}

// /api/x-media/<番号> を引く。apiGet は使わない — 401 で画面ごと読み直すので、
// 未ログインの公開ビューで開くと読み直しが繰り返される。ここは黙ってリンクに戻す
async function requestXPost(id: string): Promise<XPostMediaList | null> {
  const response = await fetch(`/api/x-media/${id}`, { credentials: "same-origin" });
  const opened = openEnvelope(response.status, await response.json().catch(() => null));
  if (!opened.ok) {
    return null;
  }
  const media = (opened.data as { media?: unknown } | null)?.media;
  // 形の違う項目は null にする (捨てると位置がずれる)
  return Array.isArray(media) ? media.map((item) => (isXPostMedia(item) ? item : null)) : null;
}

function loadXPost(id: string): Promise<XPostMediaList | null> {
  const hit = xPostRequests.get(id);
  if (hit !== undefined && Date.now() - hit.at < X_POST_CACHE_TTL_MS) {
    return hit.request;
  }
  const request = requestXPost(id).catch(() => null);
  xPostRequests.delete(id);
  xPostRequests.set(id, { at: Date.now(), request });
  if (xPostRequests.size > X_POST_CACHE_MAX) {
    const oldest = xPostRequests.keys().next().value;
    if (oldest !== undefined) {
      xPostRequests.delete(oldest);
    }
  }
  // 失敗は覚えない (次に開いたときに引き直す)
  void request.then((media) => {
    if (media === null) {
      xPostRequests.delete(id);
    }
  });
  return request;
}

function useXPost(id: string): XPostState {
  const [state, setState] = useState<{ id: string; value: XPostState }>({
    id,
    value: { status: "loading" },
  });
  useEffect(() => {
    let alive = true;
    void loadXPost(id).then((media) => {
      if (alive) {
        setState({ id, value: media === null ? { status: "failed" } : { status: "ready", media } });
      }
    });
    return () => {
      alive = false;
    };
  }, [id]);
  return state.id === id ? state.value : { status: "loading" };
}

// X の投稿の URL (`https://x.com/<name>/status/<番号>`) に貼られた画像・動画を描く。
// 投稿の URL は HTML のページなので、実体の URL はサーバー (/api/x-media) が
// X の埋め込み用の窓口から引く。引けなければ投稿へのリンクに戻る
export function XPostEmbed({
  src,
  postRef,
  label,
  width,
}: {
  src: string;
  postRef: XPostRef;
  label: string;
  width: number | null;
}) {
  const state = useXPost(postRef.id);
  // 画像が読めなかったら、実体 (pbs.twimg.com) ではなく投稿へのリンクに戻す。
  // 動画は openHref で同じことをしている
  const [failedImage, setFailedImage] = useState<string | null>(null);
  if (state.status === "loading") {
    return (
      <span className="block text-sm text-gray-500" aria-busy="true">
        X の投稿を読み込み中…
      </span>
    );
  }
  const media = state.status === "ready" ? state.media[postRef.index - 1] : undefined;
  if (media === undefined || media === null || failedImage === media.url) {
    return <ExternalLink href={src} label={label} />;
  }
  if (media.kind === "image") {
    return (
      <ZoomableImage
        src={media.url}
        alt={label}
        width={width ?? undefined}
        onLoadFailed={() => setFailedImage(media.url)}
      />
    );
  }
  return (
    <ExternalVideo
      src={media.url}
      poster={media.poster}
      openHref={src}
      label={label}
      width={width}
    />
  );
}
