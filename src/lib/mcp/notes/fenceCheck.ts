// MCP がノートに書き込む前の、図のフェンスの検査 (docs/138 §4-4)。
//
// **画面が使うのと同じ描画コア**に通す。手元の版で読めない図は、ノートを開いても
// 図にならないので、書き込む前に返してモデルに直させる。
//
// 検査するのは tommie-fence の 9 種類。circuitikz (TeX) と mermaid などは
// 見ない (TeX を回すのは重く、今までも画面で直す物)
import { compileCircuit } from 'circuit-fence/core'
import { LARGE_SVG_MESSAGE, LONG_LINE_MESSAGE, MAX_SVG_CHARS, tooLongLine } from '../../circuit/sourceLimits'
import { errorText } from '../../errorMessage'
import { renderBoardFence } from '../../markdown/boardRender'
import type { Fence } from '../../markdown/extractFences'
import { CIRCUIT_LANG, isBoardLang, type BoardLang } from '../../markdown/fenceLanguages'
import { fencesIn } from './parsed'

export type CheckedLang = typeof CIRCUIT_LANG | BoardLang

// 1 枚のフェンスの字数の上限。描画は同期で打ち切りが無いので、大きすぎる物は
// 描かずに断る。実物の図は数千字
export const MAX_FENCE_CHARS = 16_000

export interface FenceCheckResult {
  // 読めなかった所。1 つでもあれば書き込まない
  errors: string[]
  // 図は描けるが伝えたい所 (つながりの注意など)
  warnings: string[]
}

interface Issue {
  readonly line: number | null
  readonly message: string
}

const format = ({ line, message }: Issue): string => (line === null ? message : `${line} 行目: ${message}`)

const isChecked = (fence: Fence): fence is Fence<CheckedLang> =>
  fence.lang === CIRCUIT_LANG || isBoardLang(fence.lang)

export function checkableFences(markdown: string): Fence<CheckedLang>[] {
  return fencesIn(markdown).filter(isChecked)
}

export const fenceKey = (fence: Fence): string => `${fence.lang}\n${fence.source}`

// after にあって before に無いフェンス。**前からある図は見ない** — 古い図が
// 読めなくても、ほかの所の書き足しは止めない
export function addedFences(before: string, after: string): Fence<CheckedLang>[] {
  const old = new Set(checkableFences(before).map(fenceKey))
  return checkableFences(after).filter((fence) => !old.has(fenceKey(fence)))
}

function checkCircuit(source: string): FenceCheckResult {
  const compiled = compileCircuit(source, { erc: true })
  const errors = compiled.errors.map(format)
  if (compiled.svg === null && errors.length === 0) {
    errors.push('回路図を組み立てられませんでした')
  }
  if (compiled.svg !== null && compiled.svg.length > MAX_SVG_CHARS) {
    errors.push(LARGE_SVG_MESSAGE)
  }
  // `style: debug: off` の図はお知らせを出さない (circuit/yaml.ts と同じ)
  const warnings = compiled.debug ? [...compiled.notices, ...compiled.erc].map(format) : []
  return { errors, warnings }
}

async function checkBoard(lang: BoardLang, source: string): Promise<FenceCheckResult> {
  // 添付のデータ (data:) はここでは渡さない。無いことは処理系がお知らせで返す
  const { issues } = await renderBoardFence(lang, source)
  return {
    errors: issues.filter((issue) => !issue.notice).map(format),
    warnings: issues.filter((issue) => issue.notice).map(format),
  }
}

function tooLarge(source: string): string | null {
  if (source.length > MAX_FENCE_CHARS) {
    return `フェンスが大きすぎます (${MAX_FENCE_CHARS} 字まで)`
  }
  const line = tooLongLine(source)
  return line === null ? null : format({ line, message: LONG_LINE_MESSAGE })
}

export async function checkFence(lang: CheckedLang, source: string): Promise<FenceCheckResult> {
  const reason = tooLarge(source)
  if (reason !== null) {
    return { errors: [reason], warnings: [] }
  }
  try {
    return lang === CIRCUIT_LANG ? checkCircuit(source) : await checkBoard(lang, source)
  } catch (error) {
    return { errors: [errorText(error)], warnings: [] }
  }
}
