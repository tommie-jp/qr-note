// 右クリックした画像の URL と出典の URL を決める (docs/137 §3-2)。
// chrome.* に触らない純関数だけを置き、vitest で確かめる。

const X_MEDIA_HOST = 'pbs.twimg.com'
const X_MEDIA_PATH = '/media/'
// 古い形の大きさの指定 (`…/media/<id>.jpg:large`)
const LEGACY_SIZE_SUFFIX = /:[a-z0-9]+$/i
const LEGACY_EXTENSION = /\.(?:jpe?g|png|gif|webp)$/i

// X の投稿。規則はサーバの lib/external/xPostUrl.ts の X_POST_RE と揃える
// (ユーザー名は 1〜15 字の英数字と _。`/photo/n`・`/video/n` で何枚目かを指せる)
const X_POST_RE =
  /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,20})(?:\/(?:video|photo)\/[1-4])?\/?(?:[?#]|$)/i

const FETCHABLE_PROTOCOLS = new Set(['http:', 'https:'])

function parseUrl(raw) {
  if (typeof raw !== 'string') {
    return null
  }
  try {
    return new URL(raw)
  } catch {
    return null
  }
}

// X の画像を原寸の URL にする。タイムラインの画像は縮小版 (name=small など) なので、
// そのまま取ると小さい。X の画像でなければ手を付けない
export function originalImageUrl(srcUrl) {
  const url = parseUrl(srcUrl)
  if (url === null || url.hostname !== X_MEDIA_HOST || !url.pathname.startsWith(X_MEDIA_PATH)) {
    return srcUrl
  }
  if (url.searchParams.has('format')) {
    url.searchParams.set('name', 'orig')
    return url.href
  }
  const path = url.pathname.replace(LEGACY_SIZE_SUFFIX, '')
  if (!LEGACY_EXTENSION.test(path)) {
    return srcUrl
  }
  url.pathname = `${path}:orig`
  return url.href
}

// 拡張が取りに行ってよい画像の URL か。data: や blob: は初版では扱わない
// (blob: はページの中でしか読めない)。file: や chrome: は取りに行かせない
export function fetchableImageUrl(srcUrl) {
  const url = parseUrl(srcUrl)
  return url !== null && FETCHABLE_PROTOCOLS.has(url.protocol)
}

function xPostUrl(raw) {
  const match = typeof raw === 'string' ? X_POST_RE.exec(raw) : null
  return match === null ? null : `https://x.com/${match[1]}/status/${match[2]}`
}

// 出典の URL。X の投稿なら投稿そのものの URL (`/photo/n` を落とす) を、
// そうでなければ画像のあったページの URL を返す。
//
// タイムラインでは画像が投稿へのリンクに包まれているので linkUrl に投稿が入る。
// 画像を開いた画面 (ライトボックス) ではリンクが無く、pageUrl が投稿の形になる。
// X 以外で画像を包むリンクは記事や拡大表示など何でもあるので、出典には使わない
export function clipSourceUrl({ linkUrl, pageUrl }) {
  return xPostUrl(linkUrl) ?? xPostUrl(pageUrl) ?? pageUrl ?? null
}
