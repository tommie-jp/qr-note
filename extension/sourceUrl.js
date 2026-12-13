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

// 拡張が取りに行ってよい画像・動画の URL か。data: や blob: は扱わない
// (blob: はページの中でしか読めない)。file: や chrome: は取りに行かせない
export function fetchableMediaUrl(srcUrl) {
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

// X の投稿 1 件の中で、動画を何本まで載せられるか (X の規則)
const MAX_MEDIA_PER_POST = 4

// 投稿する X の動画 (docs/137 §3-5)。lastVideo は content script (xContextMenu.js) が
// 右クリックの時に控えた { postUrl, index }。控えが無い (content script の入る前に
// 開いていたタブなど) ときは、ページが投稿の画面ならその 1 本目にする。
// 動画の本体は blob: で流し込まれていて拡張からは読めないので、サーバが投稿の
// 番号から取る。ここは投稿の URL と何本目かを決めるだけ
export function xVideoTarget(lastVideo, pageUrl) {
  const postUrl = xPostUrl(lastVideo?.postUrl) ?? xPostUrl(pageUrl)
  if (postUrl === null) {
    return null
  }
  const raw = lastVideo?.index
  const index = Number.isInteger(raw) && raw >= 1 && raw <= MAX_MEDIA_PER_POST ? raw : 1
  return { postUrl, videoUrl: `${postUrl}/video/${index}` }
}

// 右クリックした動画を投稿できるか (docs/137 §3-8)。video は content script (videoMenu.js) が
// 送ってきた { src, live, postUrl }。動画の上でなければ null で、そのときは項目を出したまま
// にする (フレームの中など、content script が見られなかった動画のため)。
//
//   ライブ配信 (終わりが無い)        … 保存も URL も意味を成さないので出さない
//   src が http(s)                   … 拡張が取れる
//   blob: でも X の投稿が突き止まる  … サーバが X から取る (§3-5)
//   それ以外の blob: (YouTube など)  … 取れないので出さない
export function videoPostable(video, pageUrl) {
  if (video === null || video === undefined) {
    return true
  }
  if (video.live === true) {
    return false
  }
  return fetchableMediaUrl(video.src) || xVideoTarget({ postUrl: video.postUrl }, pageUrl) !== null
}
