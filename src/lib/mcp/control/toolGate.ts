// ツールの呼び出しに、記録と遮断を挟む (docs/142 §4)。DB は引数で受け取る。
//
//   読み取り … 実行してから記録する
//   書き込み … 読み取り専用なら断る。**先に行を置いてから**数えて実行する。
//              行を置けなければ書かない (記録の無い書き込みを作らない)。置いてから
//              数えるので、同時にたくさん来ても上限を超えて通らない
import { WRITE_LIMIT_PER_HOUR } from '../audit/events'
import { ToolError, type McpTool } from '../types'

export type ReadOnlyReason = 'manual' | 'limit'

export interface CallRecord {
  // 画面に出すツールの名前 (title)
  readonly tool: string
  readonly isWrite: boolean
  // null = 実行の途中
  readonly ok: boolean | null
  readonly itemId: string | null
  readonly detail: string | null
}

export interface ToolGateDeps {
  readonly readOnly: () => Promise<ReadOnlyReason | null>
  readonly begin: (record: CallRecord) => Promise<string>
  readonly finish: (id: string, result: Pick<CallRecord, 'ok' | 'itemId' | 'detail'>) => Promise<void>
  // 読み取り。失敗しても投げない
  readonly record: (record: CallRecord) => Promise<void>
  // 読み取り専用で断った書き込み。連打されうるので 1 行にまとめる。失敗しても投げない
  readonly refused: (record: CallRecord) => Promise<void>
  // この 1 時間の書き込みの数 (いま置いた行を含む)
  readonly recentWrites: () => Promise<number>
  readonly tripWriteLimit: () => Promise<void>
}

const READ_ONLY_MESSAGE =
  '読み取り専用にしているので書き込めません。QR ノートの「Claude との接続」で解除できます'
const LIMIT_MESSAGE = `書き込みが 1 時間の上限 (${WRITE_LIMIT_PER_HOUR} 回) を超えたので、読み取り専用に切り替えました。QR ノートの「Claude との接続」で解除できます`

const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

// 記録する失敗の理由。Claude に見せてよい文言の 1 行目だけ (図の検査エラーは 2 行目
// から本文の字を引用する。内部のエラーは載せない)
const failureOf = (error: unknown): string =>
  error instanceof ToolError ? error.message.split('\n')[0] : 'サーバのエラー'

async function runRead(tool: McpTool<null>, args: Record<string, unknown>, deps: ToolGateDeps) {
  const base = { tool: tool.title, isWrite: false, itemId: textOf(args.itemId) }
  try {
    const result = await tool.run(args, null)
    await deps.record({ ...base, ok: true, itemId: textOf(result.itemId) ?? base.itemId, detail: textOf(args.query) })
    return result
  } catch (error) {
    await deps.record({ ...base, ok: false, detail: failureOf(error) })
    throw error
  }
}

async function runWrite(tool: McpTool<null>, args: Record<string, unknown>, deps: ToolGateDeps) {
  const base = { tool: tool.title, isWrite: true, itemId: textOf(args.itemId) }
  if ((await deps.readOnly()) !== null) {
    await deps.refused({ ...base, ok: false, detail: '読み取り専用のため断りました' })
    throw new ToolError(READ_ONLY_MESSAGE)
  }
  const id = await deps.begin({ ...base, ok: null, detail: null })
  if ((await deps.recentWrites()) > WRITE_LIMIT_PER_HOUR) {
    await deps.finish(id, { ok: false, itemId: base.itemId, detail: '1 時間の書き込みの上限を超えました' })
    await deps.tripWriteLimit()
    throw new ToolError(LIMIT_MESSAGE)
  }
  try {
    const result = await tool.run(args, null)
    await deps.finish(id, { ok: true, itemId: textOf(result.itemId) ?? base.itemId, detail: null })
    return result
  } catch (error) {
    await deps.finish(id, { ok: false, itemId: base.itemId, detail: failureOf(error) })
    throw error
  }
}

export function gateTools(tools: readonly McpTool<null>[], deps: ToolGateDeps): McpTool<null>[] {
  return tools.map((tool) => ({
    ...tool,
    // readOnlyHint が true と言っていない物は、書き込みとして扱う
    run: (args) =>
      tool.annotations?.readOnlyHint === true ? runRead(tool, args, deps) : runWrite(tool, args, deps),
  }))
}
