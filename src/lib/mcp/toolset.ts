// 権限 (scope) 1 つぶんの MCP のツールのまとまり (docs/138 §4)。
// 接続のトークンが持つ権限に合わせて、見せるツールと使い方を組む
import type { McpTool } from './types'

export interface McpToolset {
  readonly scope: string
  // initialize の結果に載せる、モデル向けの使い方
  readonly instructions: string
  // 使う側の文脈 (DB の口・URL の土台) を結んだツール。origin はノートを開く URL の土台
  readonly tools: (origin: string) => readonly McpTool<null>[]
}

export function bindContext<Ctx>(tools: readonly McpTool<Ctx>[], context: Ctx): McpTool<null>[] {
  return tools.map((tool) => ({ ...tool, run: (args) => tool.run(args, context) }))
}

// scope は空白区切り (OAuth の作法)
export function grantedToolsets(toolsets: readonly McpToolset[], scope: string): McpToolset[] {
  const granted = new Set(scope.split(' '))
  return toolsets.filter((toolset) => granted.has(toolset.scope))
}
