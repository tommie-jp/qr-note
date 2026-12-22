import 'server-only'
import { optimizeCircuitSvg } from './optimizeSvg'
import { VERSION, compileCircuit, finishSvg } from 'circuit-fence/core'
import { assertSafeCircuitSvg, circuitHash } from './hash'
import type { CircuitIssue, CircuitResult } from './types'
import { prisma } from '../db'
import { errorText } from '../errorMessage'

// 回路 YAML フェンス (docs/91-回路YAMLフェンス計画.md) の描画。
//
// circuit-fence のコアが「YAML → 検証 → SVG」までを**同期の純関数**でやってくれる
// (0.71.0 から TeX を使わず自前で描く)。この層がすることは 2 つだけ:
//
//   1. compileCircuit を通し、図が無ければ行番号つきで返す
//   2. 仕上げ (塗り替え → 外寸 → 刻印) をして検査し、DB に控える
//      (一覧のサムネとオフラインは控えから引く)
//
// **描画はこのプロセスの中で走り、打ち切りが無い** (TeX の頃は子プロセス +
// 10 秒だった)。コア側の上限 (部品 200・配線 500) だけでは止まらない入力が
// あるので、入力の行と出力の SVG の大きさでも断る (下の定数)

// 1 行の長さと、続けて書ける空白の数。コアはエラー 1 件ごとに元の行を抜き出し、
// その処理が空白の長さの 2 乗の時間になる (32,000 字の 1 行で数分止まる)。
// 実物の図は 1 行 86 字・空白 6 個まで
const MAX_LINE_CHARS = 1000
const LONG_SPACE_RUN = /\s{101}/

// 仕上げる SVG の字数。`- source` の注釈は本文を図へ書き出すので、並べると
// 数十 MB になり、検査と svgo で何分も止まる。実物の図は最大 12 万字
const MAX_SVG_CHARS = 1_000_000

// キャッシュキーに混ぜる版。同じ YAML でも circuit-fence が変われば絵が変わる。
// circuitikz フェンスとは版の綴りが違うので、同じ本文が 2 つの言語で書かれても
// 別の行になる (取り違えは起きない)
const YAML_RENDERER_VERSION = `circuit-fence-${VERSION}`

// フェンスの中身から決まる、キャッシュの主キー
export function circuitYamlHash(source: string): string {
  return circuitHash(source, YAML_RENDERER_VERSION)
}

// 「N 行目: 理由」に整形する。行が分からないもの (図全体に関わる指摘) は
// 行番号を付けずにそのまま出す
function formatFenceError(error: { line: number | null; message: string }): string {
  return error.line === null ? error.message : `${error.line} 行目: ${error.message}`
}

// 処理系の 1 件を、この層の形 (CircuitIssue) に写す。
// **余分なキーを持ち込まない** — 結果はサーバ→クライアントの境界を越える
const toIssue = (issue: { line: number | null; message: string }): CircuitIssue => ({
  line: issue.line,
  message: issue.message,
})

// 長すぎる行があれば、その行番号 (1 始まり)。無ければ null
function tooLongLine(source: string): number | null {
  const index = source
    .split(/\r\n?|\n/)
    .findIndex((line) => line.length > MAX_LINE_CHARS || LONG_SPACE_RUN.test(line))
  return index === -1 ? null : index + 1
}

// フェンス 1 つを描く。**投げない** — 呼び出し側 (planCircuits) の約束は
// 誰にも await されないまま解けることがあり、投げるとプロセスごと落ちうる
export async function renderCircuitYaml(source: string): Promise<CircuitResult> {
  try {
    return await compileAndStore(source)
  } catch (e) {
    return { error: errorText(e), texLog: '', notices: [] }
  }
}

async function compileAndStore(source: string): Promise<CircuitResult> {
  const line = tooLongLine(source)
  if (line !== null) {
    const message = `1 行が長すぎます (${MAX_LINE_CHARS} 字まで。空白は続けて 100 個まで)`
    return { error: formatFenceError({ line, message }), texLog: '', notices: [] }
  }

  const compiled = compileCircuit(source)

  // お知らせは書き手が図ごとに伏せられる (`style: debug: off`)。
  // **伏せるのは出す側の仕事** — compileCircuit は伏せた図でも notices を
  // 返し続けるので、ここで落とさないと「出さない」が「無かったことにする」
  // に化ける (circuit-fence の約束 5)
  const notices = compiled.debug ? compiled.notices.map(toIssue) : []

  // **図を 1 つも組めなかったときだけエラー**にする (circuit-fence 0.8.0)。
  // 読めない行があっても、組めた分があれば描いて見せたほうが直しやすい —
  // 実体配線図 (docs/97) と同じ扱い。
  // **行番号は YAML のもの**で、これが circuitikz フェンスに対する取り柄
  if (compiled.svg === null) {
    return {
      error: compiled.errors.map(formatFenceError).join('\n') || '回路図を組み立てられませんでした',
      texLog: '',
      notices,
    }
  }

  // 読めなかった行。**debug では伏せない** (上の notices と違うところ) —
  // 直さない限り図が変わらないので、承知のうえで黙らせる類のものではない
  const errors = compiled.errors.map(toIssue)

  const drawn = compiled.svg
  try {
    if (drawn.length > MAX_SVG_CHARS) {
      throw new Error('図が大きすぎます (部品や `- source` の注釈を減らしてください)')
    }
    const svg = await readOrStore(circuitYamlHash(source), () =>
      // 仕上げの順番には意味があるので core の finishSvg に任せる
      // (テーマの色に塗り替える → 外寸 → 刻印)。注釈の字はもう入っている
      finishSvg(drawn, { notes: [], theme: compiled.theme, width: compiled.width }),
    )
    return { svg, notices, errors }
  } catch (e) {
    // 図が無いので成功の側では返せない。**読めなかった行はここで捨てない** —
    // 失敗の理由の後ろに並べる (捨てると、直すべき行が画面から消える)
    return {
      error: [errorText(e), ...compiled.errors.map(formatFenceError)].join('\n'),
      texLog: '',
      notices,
    }
  }
}

async function readOrStore(hash: string, finish: () => string): Promise<string> {
  const cached = await prisma.circuitSvg.findUnique({ where: { hash } }).catch(() => null)
  if (cached) {
    // キャッシュ済みも毎回検査する。検査を書き換えたときに版を上げ忘れても
    // 古い行が素通りしないようにするため (circuitCache と同じ)
    return assertSafeCircuitSvg(cached.svg)
  }

  // **仕上げた後の SVG を控える。** 保存できなくても描けた図は返す
  // (次回また描き直すだけ)。控える前に軽くする (docs/124 §2)。返すのも軽くした方
  const optimized = optimizeCircuitSvg(assertSafeCircuitSvg(finish()))
  await prisma.circuitSvg.create({ data: { hash, svg: optimized } }).catch(() => undefined)

  return optimized
}
