// X の投稿の画像・動画を端末から引く (docs/133-外部メディア表示計画.md §9・§10)。
// 本文の閲覧 (ExternalEmbeds の XPostEmbed) と一覧のサムネ (ExternalRowThumb) が
// 同じ控えを使う — 一覧で引いた投稿は、開いたノートで引き直さない。
import { openEnvelope } from "@/lib/api/envelope";
import type { XPostMedia } from "@/lib/external/xPostUrl";

// 投稿の中の画像・動画。描けない項目は null (位置を保つ。/video/2 の 2 がこの添字)
export type XPostMediaList = readonly (XPostMedia | null)[];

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

export function loadXPost(id: string): Promise<XPostMediaList | null> {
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
