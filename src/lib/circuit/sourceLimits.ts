// 図のフェンスをサーバで描くときの、入力と出力の上限。純関数だけの葉 —
// 描画 (circuit/yaml.ts) と、MCP の書き込み前の検査 (mcp/notes/fenceCheck.ts) が読む。
//
// **描画はこのプロセスの中で走り、打ち切りが無い** (TeX の頃は子プロセス +
// 10 秒だった)。コア側の上限 (部品 200・配線 500) だけでは止まらない入力が
// あるので、入力の行と出力の SVG の大きさでも断る

// 1 行の長さと、続けて書ける空白の数。コアはエラー 1 件ごとに元の行を抜き出し、
// その処理が空白の長さの 2 乗の時間になる (32,000 字の 1 行で数分止まる)。
// 実物の図は 1 行 86 字・空白 6 個まで
export const MAX_LINE_CHARS = 1000
const LONG_SPACE_RUN = /\s{101}/

// 仕上げる SVG の字数。`- source` の注釈は本文を図へ書き出すので、並べると
// 数十 MB になり、検査と svgo で何分も止まる。実物の図は最大 12 万字
export const MAX_SVG_CHARS = 1_000_000

export const LONG_LINE_MESSAGE = `1 行が長すぎます (${MAX_LINE_CHARS} 字まで。空白は続けて 100 個まで)`
export const LARGE_SVG_MESSAGE = '図が大きすぎます (部品や `- source` の注釈を減らしてください)'

// 長すぎる行があれば、その行番号 (1 始まり)。無ければ null
export function tooLongLine(source: string): number | null {
  const index = source
    .split(/\r\n?|\n/)
    .findIndex((line) => line.length > MAX_LINE_CHARS || LONG_SPACE_RUN.test(line))
  return index === -1 ? null : index + 1
}
