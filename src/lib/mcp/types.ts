// MCP のツールの形 (docs/138-MCP対応計画.md §4)。モジュールがこれを満たすツールを
// 並べ、lib/mcp/protocol.ts が tools/list と tools/call に写す

// ツールの実行で、利用者 (Claude) に見せてよい失敗。tools/call の結果に
// isError: true で返す (JSON-RPC のエラーにはしない。モデルが読んで直せるように)
export class ToolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ToolError'
  }
}

export interface ToolAnnotations {
  readonly title?: string
  readonly readOnlyHint?: boolean
  readonly destructiveHint?: boolean
  readonly idempotentHint?: boolean
  readonly openWorldHint?: boolean
}

export interface McpTool<Ctx> {
  readonly name: string
  readonly title: string
  readonly description: string
  // JSON Schema (type: object)
  readonly inputSchema: Readonly<Record<string, unknown>>
  readonly annotations?: ToolAnnotations
  // 戻り値は JSON にして text で返す。structuredContent にも同じものを載せる
  readonly run: (args: Record<string, unknown>, ctx: Ctx) => Promise<Record<string, unknown>>
}
