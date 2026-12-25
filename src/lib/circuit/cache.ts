import 'server-only'
import { type CircuitFence, circuitKey, extractCircuitFences } from './fences'
import {
  type CircuitMap,
  MAX_CIRCUITS_PER_MEMO,
  type PendingCircuit,
  type PendingCircuitMap,
} from './types'
import { renderCircuitYaml } from './yaml'

// 本文 1 つぶんの回路図をまとめて描く。1 枚ずつの描画と DB の控えは
// circuit/yaml.ts が持つ。
//
// 以前は TeX で描く circuitikz フェンスもここが受け持っていたが、2026-12 に
// 描画ごと削除した (docs/91 §0)。旧記法のフェンスはコードブロックのまま出る

const keyOf = (fence: CircuitFence): string => circuitKey(fence.lang, fence.source)

// 本文中のすべての回路フェンスの描画を**始めるだけ**始めて、図ごとの約束を
// マップにする。待たない (docs/85-回路図表示待ち計画.md §3)。
//
// 閲覧画面 (ItemView / PublicItemView) はこちらを使う。React はその約束を
// CircuitDiagram (Suspense) に渡して、解けた図から順に流し込む。
//
// **約束は決して reject しない** (renderCircuitYaml が結果に畳む)。誰にも
// await されないまま解けることがあり、投げると unhandled rejection で
// プロセスごと落ちうる
export function planCircuits(markdown: string): PendingCircuitMap {
  // 上限で落とすのは後ろから。本文に出てくる順に並んでいる
  const fences = extractCircuitFences(markdown)
  const drawn = fences
    .slice(0, MAX_CIRCUITS_PER_MEMO)
    .map((fence): [string, PendingCircuit] => [keyOf(fence), renderCircuitYaml(fence.source)])
  const refused = fences
    .slice(MAX_CIRCUITS_PER_MEMO)
    .map((fence): [string, PendingCircuit] => [
      keyOf(fence),
      { error: `1 つのメモに描ける回路図は ${MAX_CIRCUITS_PER_MEMO} 個までです` },
    ])
  return new Map([...drawn, ...refused])
}

// 本文中のすべての回路フェンスを描画し、描き終わってから返す。
//
// 待ってよい場所だけが使う — オフライン持ち出し (圏外で描けないので先に
// 済ませる) と、保存後の先読み (updateMemoAction の after)。
// **画面を描く経路からは呼ばない** (planCircuits のほうを使う)
export async function renderCircuits(markdown: string): Promise<CircuitMap> {
  const planned = [...planCircuits(markdown)]
  const settled = await Promise.all(
    planned.map(async ([key, pending]) => [key, await pending] as const),
  )
  return new Map(settled)
}
