// 回路図 SVG キャッシュの主キーと、出力 SVG の検査 (docs/93-リファクタリング計画.md §2-2)。
//
// 描画の本体 (circuit/yaml.ts) から切り出した純粋関数だけを置く。
// **このファイルに prisma を足さないこと** (node:crypto だけを使う)

import 'server-only'
import { createHash } from 'node:crypto'
import { assertSafeSvg } from '../markdown/safeSvg'
import { createSafeSvgMemo } from './safeSvgMemo'

// 本文 + レンダラ版から決まる、キャッシュの主キー。版は描く側が渡す
// (circuit/yaml.ts の circuitYamlHash)。混ぜないと、描き方が変わっても
// 古い SVG を返し続ける。
//
// **改行コードは揃えてから混ぜる** (docs/85-回路図表示待ち計画.md §6)。
// 同じ図の同じソースが、経路によって CRLF と LF の 2 通りで届く:
//   - 閲覧 … DB の本文そのまま (取り込んだファイルが CRLF ならそのまま残る)
//   - 編集のライブプレビュー … CodeMirror が読み書きする時点で LF に揃う
// 図は改行コードに依らず同じなのに、そのまま混ぜると別の鍵になり、同じ図を
// 2 度描いて 2 行溜める
export function circuitHash(source: string, version: string): string {
  const normalized = source.replace(/\r\n?/g, '\n')
  return createHash('sha256').update(`${version}\n${normalized}`).digest('hex')
}

// 出力 SVG の検査は markdown/safeSvg.ts に移した。実体配線図 (breadboard /
// perfboard) はブラウザで描くので、`server-only` のこのファイルからは呼べない
// (docs/97)。**綴りは変えずに出す** — 呼び手 (circuit/yaml.ts・
// optimizeSvg.ts・同期・配信 route) と試験はそのままで、検査の実体は 1 つに保つ。
//
// サーバでは検査済みを中身の SHA-256 で覚え、同じ中身は 2 度検査しない
// (circuit/safeSvgMemo.ts。docs/123 §12-7)。ブラウザ側 (BoardDiagram) は
// safeSvg.ts を直に呼ぶので控えを持たない
const safeSvgMemo = createSafeSvgMemo(assertSafeSvg)

export function assertSafeCircuitSvg(svg: string): string {
  return safeSvgMemo.check(svg)
}
