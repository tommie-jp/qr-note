import {
  CIRCUIT_LANG,
  type CircuitLang,
  circuitKey,
  isCircuitLang,
} from '../markdown/fenceLanguages'
import { extractFences, uniqueBy, type Fence } from '../markdown/extractFences'

// 回路フェンスまわりの定義は fenceLanguages に集約 (client も読む葉モジュール)。
// 本文の解析が要る呼び出し側は、remark を抱えたこちらから一式を受け取れる
export { CIRCUIT_LANG, circuitKey, isCircuitLang }
export type { CircuitLang }

// 取り出した 1 つのフェンス。source は trim 済み
export interface CircuitFence {
  readonly lang: CircuitLang
  readonly source: string
}

// 本文から回路フェンスの中身を重複なしで取り出す。
// 正規表現ではなく remark でパースするのは、フェンスの入れ子や
// インデントの解釈を react-markdown 側と必ず一致させるため
// (ズレると描画済みの図を引けずコードブロックのまま出てしまう。
// 解析そのものは markdown/extractFences.ts が matrix・health と共有する)。
//
// **本文に出てくる順**で返す。順が要るのは 1 メモあたりの枚数上限
// (MAX_CIRCUITS_PER_MEMO) で 9 枚目から先を落とすときに、「後ろから」で
// なければ書いた人の期待と食い違うため。
//
// matrix・health と違い、中身が空のフェンスは捨てる
export function extractCircuitFences(markdown: string): CircuitFence[] {
  return pickCircuitFences(extractFences(markdown, isCircuitLang))
}

// 取り出し済みのフェンスから、描く回路だけを (空と重複を除いて) 選ぶ
export function pickCircuitFences(fences: readonly Fence[]): CircuitFence[] {
  return uniqueBy(
    fences.filter((fence): fence is CircuitFence => isCircuitLang(fence.lang) && fence.source !== ''),
    (fence) => circuitKey(fence.lang, fence.source),
  )
}

// 本文が回路フェンスを 1 つも含まないと**確実に**言えるか。
//
// remark の解析は全ノートに掛けると安くないので、その前の足切りに使う
// (``` でも ~~~ でも言語名は本文に現れる)
export function hasNoCircuitFence(memo: string): boolean {
  return !memo.includes(CIRCUIT_LANG)
}
