// 画像記法 `![](src)` の src が外部のサイトを指すか (docs/133-外部メディア表示計画.md §3)。
//
// 自前の添付は本文に相対パス (`/api/images/…`・`/api/secrets/…`) で入るので、
// 絶対 URL ならそれは外部と見てよい。閲覧 (サーバー) と編集 (client) の両方から
// 読むので、prisma や sharp を含まない純関数だけを置く (imgSrcKind.ts と同じ制約)。

const HTTPS_RE = /^https:\/\//i
const HTTP_RE = /^http:\/\//i

// https の外部 URL。ノートの中で直リンクで表示する対象
export function isExternalSrc(src: string): boolean {
  return HTTPS_RE.test(src)
}

// ブラウザがそのまま表示できる画像の拡張子 (editor/dropFiles.ts と同じ並び + ico)。
// これを持つ外部 URL は画像と決めて描く。持たない URL (`…/photo?w=800`・X の投稿) は
// 形式が判らないので、閲覧が実際に読ませて決める (docs/133 §9)
const IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|webp|avif|svg|bmp|ico)(?:[?#]|$)/i

export function hasImageExtension(src: string): boolean {
  return IMAGE_EXT_RE.test(src)
}

// http の外部 URL。CSP (`img-src … https:`) で読めないので、表示せずリンクにする
export function isInsecureSrc(src: string): boolean {
  return HTTP_RE.test(src)
}
