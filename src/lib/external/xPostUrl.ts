// X (旧 Twitter) の投稿 URL を読む (docs/133-外部メディア表示計画.md §9)。
//
// 投稿の URL (`https://x.com/<name>/status/<番号>`) が返すのは HTML のページで、
// 動画ファイルではない。動画の実体 (video.twimg.com の mp4) は、投稿の番号から
// サーバーが引く (external/xPost.ts・api/x-media/[id])。ここは URL から番号を
// 取り出すだけの純関数で、閲覧 (サーバー・client) からも読む。

// x.com・twitter.com (www.・mobile. 付きも) の投稿。`/video/2`・`/photo/1` で
// 投稿の中の何番目かを指せる。ユーザー名は 1〜15 字の英数字と _ (X の規則)
const X_POST_RE =
  /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/(\d{1,20})(?:\/(?:video|photo)\/([1-4]))?\/?(?:[?#]|$)/i

// 投稿の番号。外から来る値 (URL の動的セグメント) の検算にも使う
const X_POST_ID_RE = /^\d{1,20}$/

export interface XPostRef {
  readonly id: string
  // 投稿の中の何番目の画像・動画か (1 から)。指定が無ければ 1
  readonly index: number
}

export function xPostRef(url: string): XPostRef | null {
  const match = X_POST_RE.exec(url)
  if (match === null) {
    return null
  }
  return { id: match[1], index: match[2] === undefined ? 1 : Number(match[2]) }
}

export function isXPostId(code: string): boolean {
  return X_POST_ID_RE.test(code)
}

// 投稿の中の画像・動画 1 つ。サーバーが返し、閲覧が描く
export interface XPostMedia {
  readonly kind: 'video' | 'image'
  // 動画は video.twimg.com の mp4、画像は pbs.twimg.com
  readonly url: string
  // 動画の最初の 1 枚 (pbs.twimg.com)。画像では無い
  readonly poster: string | null
}
