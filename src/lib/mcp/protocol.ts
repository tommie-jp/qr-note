// MCP (Model Context Protocol) の JSON-RPC を捌く (docs/138-MCP対応計画.md §4-1)。
// Request も DB も知らない。HTTP との結びつけは lib/mcp/http.ts。
//
// 公式 SDK は使わず、要るものだけを書いた。この口がやるのはツールだけ
// (resources・prompts・sampling は持たない) で、状態も持たない (Mcp-Session-Id を
// 振らない stateless の Streamable HTTP)。そうすると要る手続きは 4 つで済む:
//
//   initialize      … 版の取り決めと、ツールを持っていることの宣言
//   ping            … 生存確認
//   tools/list      … ツールの一覧
//   tools/call      … ツールの実行
//
// id の無いもの (notifications/initialized など) は通知で、返事をしない
import { ToolError, type McpTool } from './types'

// 新しい順。相手の求めた版があればそれで、無ければ先頭で答える (仕様の取り決め)
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const

export interface ServerInfo {
  readonly name: string
  readonly title: string
  readonly version: string
  // initialize の結果に載せる、モデル向けの使い方
  readonly instructions: string
}

type JsonRpcId = string | number

export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: JsonRpcId | null
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

// JSON-RPC のエラーコード
const PARSE_ERROR = -32700
const INVALID_REQUEST = -32600
const METHOD_NOT_FOUND = -32601
const INVALID_PARAMS = -32602
const INTERNAL_ERROR = -32603

function errorResponse(id: JsonRpcId | null, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isId(value: unknown): value is JsonRpcId {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
}

export function negotiateVersion(requested: unknown): string {
  return typeof requested === 'string' &&
    (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : SUPPORTED_PROTOCOL_VERSIONS[0]
}

function toolList<Ctx>(tools: readonly McpTool<Ctx>[]): unknown {
  return {
    tools: tools.map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
      ...(tool.annotations === undefined ? {} : { annotations: tool.annotations }),
    })),
  }
}

async function callTool<Ctx>(
  id: JsonRpcId,
  params: Record<string, unknown>,
  tools: readonly McpTool<Ctx>[],
  ctx: Ctx,
): Promise<JsonRpcResponse> {
  const tool = tools.find((t) => t.name === params.name)
  if (tool === undefined) {
    return errorResponse(id, INVALID_PARAMS, `知らないツールです: ${String(params.name)}`)
  }
  const args = params.arguments ?? {}
  if (!isRecord(args)) {
    return errorResponse(id, INVALID_PARAMS, 'arguments はオブジェクトで渡してください')
  }
  try {
    const result = await tool.run(args, ctx)
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
        isError: false,
      },
    }
  } catch (error) {
    if (error instanceof ToolError) {
      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: error.message }], isError: true },
      }
    }
    console.error(`MCP のツール ${tool.name} が失敗しました`, error)
    return errorResponse(id, INTERNAL_ERROR, 'サーバで処理できませんでした')
  }
}

type Envelope =
  | { readonly kind: 'request'; readonly id: JsonRpcId; readonly method: string; readonly params: Record<string, unknown> }
  | { readonly kind: 'ignore' }
  | { readonly kind: 'invalid'; readonly response: JsonRpcResponse }

// 1 通の形を確かめる。通知 (id が無い) と、こちらが要求を出していないのに届いた
// 返事 (result / error) は ignore
function readEnvelope(message: unknown): Envelope {
  if (!isRecord(message) || message.jsonrpc !== '2.0') {
    return { kind: 'invalid', response: errorResponse(null, INVALID_REQUEST, '不正な JSON-RPC です') }
  }
  if (typeof message.method !== 'string') {
    return 'result' in message || 'error' in message
      ? { kind: 'ignore' }
      : { kind: 'invalid', response: errorResponse(isId(message.id) ? message.id : null, INVALID_REQUEST, '不正な JSON-RPC です') }
  }
  if (!('id' in message)) {
    return { kind: 'ignore' }
  }
  if (!isId(message.id)) {
    return { kind: 'invalid', response: errorResponse(null, INVALID_REQUEST, 'id が不正です') }
  }
  return {
    kind: 'request',
    id: message.id,
    method: message.method,
    params: isRecord(message.params) ? message.params : {},
  }
}

// 1 通を捌く。通知 (id が無い) なら null (返事をしない)
export async function handleMessage<Ctx>(
  message: unknown,
  tools: readonly McpTool<Ctx>[],
  info: ServerInfo,
  ctx: Ctx,
): Promise<JsonRpcResponse | null> {
  const envelope = readEnvelope(message)
  if (envelope.kind === 'ignore') {
    return null
  }
  if (envelope.kind === 'invalid') {
    return envelope.response
  }
  const { id, method, params } = envelope
  switch (method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: negotiateVersion(params.protocolVersion),
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: info.name, title: info.title, version: info.version },
          instructions: info.instructions,
        },
      }
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} }
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: toolList(tools) }
    case 'tools/call':
      return callTool(id, params, tools, ctx)
    default:
      return errorResponse(id, METHOD_NOT_FOUND, `知らない手続きです: ${method}`)
  }
}

// 本文が JSON として読めなかったとき
export function parseErrorResponse(): JsonRpcResponse {
  return errorResponse(null, PARSE_ERROR, 'JSON として読めません')
}
