// MCP の口を HTTP に結ぶ (docs/138-MCP対応計画.md §4-2)。Streamable HTTP の
// うち、状態を持たない JSON の応答だけを使う:
//
//   POST   … JSON-RPC を 1 通。返事は application/json で 1 通 (通知なら 202)
//   GET    … サーバから押し出す流れ (SSE) は持たないので 405
//   DELETE … セッションを持たないので 405
//
// 認証は Bearer だけ (lib/oauth/bearer.ts)。無い・切れたトークンは 401 と
// WWW-Authenticate を返し、Claude はそれを手掛かりに OAuth をやり直す
import { authenticateBearer, readBearerToken } from '../oauth/bearer'
import { bearerChallenge } from '../oauth/metadata'
import type { AccessTokenOwner } from '../oauth/store'
import { readBodyBounded } from '../route/boundedBody'
import {
  handleMessage,
  parseErrorResponse,
  SUPPORTED_PROTOCOL_VERSIONS,
  type JsonRpcResponse,
  type ServerInfo,
} from './protocol'
import type { McpTool } from './types'

// JSON-RPC 1 通の上限。ツールの引数は短い文字列だけなので十分
export const MAX_MCP_BODY_BYTES = 64 * 1024

export interface McpHttpDeps<Ctx> {
  readonly enabled: boolean
  // 発行者 (https://qr.tommie.jp)。401 の WWW-Authenticate と Origin の照合に使う
  readonly issuer: string
  // 叩かれた URL の鍵。401 で教えるメタデータの場所に使う (鍵が正しいかは呼び出し側が
  // enabled で決める)
  readonly urlKey: string
  readonly findAccessToken: (token: string) => Promise<AccessTokenOwner | null>
  // 付いてきたトークンが通らなかった (記録する)。Bearer の形でなければ null
  readonly onInvalidToken?: (token: string | null) => Promise<void>
  // トークンの持ち主 (権限) に合わせて、見せるツールと使い方を組む
  readonly open: (owner: AccessTokenOwner) => McpSession<Ctx>
}

export interface McpSession<Ctx> {
  readonly tools: readonly McpTool<Ctx>[]
  readonly info: ServerInfo
  readonly context: Ctx
  // 認証を通った JSON-RPC を 1 通受けた (記録する)
  readonly received?: (method: string) => Promise<void>
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  })
}

function plain(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { 'cache-control': 'no-store', ...headers } })
}

// ブラウザのページから叩かれたときだけ Origin が付く。自分以外なら断る
// (仕様の DNS rebinding 対策)。Claude のサーバは Origin を付けない
function isForeignOrigin(request: Request, issuer: string): boolean {
  const origin = request.headers.get('origin')
  return origin !== null && origin !== issuer
}

// MCP-Protocol-Version が付いていて、知らない版なら断る (仕様どおり 400)。
// 付いていないのは initialize 前か古いクライアントで、通す
function hasUnsupportedVersionHeader(request: Request): boolean {
  const version = request.headers.get('mcp-protocol-version')
  return version !== null && !(SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(version)
}

function methodOf(message: unknown): string {
  const method = typeof message === 'object' && message !== null ? (message as { method?: unknown }).method : null
  return typeof method === 'string' ? method : ''
}

export async function handleMcpPost<Ctx>(request: Request, deps: McpHttpDeps<Ctx>): Promise<Response> {
  if (!deps.enabled) {
    return plain(404)
  }
  if (isForeignOrigin(request, deps.issuer)) {
    return plain(403)
  }
  const owner = await authenticateBearer(request.headers.get('authorization'), deps.findAccessToken)
  if (owner === null) {
    const authorization = request.headers.get('authorization')
    const hadToken = authorization !== null
    if (hadToken) {
      await deps.onInvalidToken?.(readBearerToken(authorization))
    }
    return json({ error: 'unauthorized' }, 401, {
      'www-authenticate': bearerChallenge(deps.issuer, deps.urlKey, hadToken ? 'invalid_token' : undefined),
    })
  }
  if (hasUnsupportedVersionHeader(request)) {
    return json({ error: 'MCP-Protocol-Version に対応していません' }, 400)
  }
  const bytes = await readBodyBounded(request, MAX_MCP_BODY_BYTES)
  if (bytes === null) {
    return json({ error: '本文が大きすぎます' }, 413)
  }
  let message: unknown
  try {
    message = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return json(parseErrorResponse(), 400)
  }
  // 2025-06-18 以降の仕様は JSON-RPC の一括 (配列) を廃した
  if (Array.isArray(message)) {
    const response: JsonRpcResponse = {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: '一括の要求には対応していません' },
    }
    return json(response, 400)
  }
  const { tools, info, context, received } = deps.open(owner)
  await received?.(methodOf(message))
  const response = await handleMessage(message, tools, info, context)
  return response === null ? plain(202) : json(response, 200)
}

export function handleMcpMethodNotAllowed(enabled: boolean): Response {
  return enabled ? plain(405, { allow: 'POST' }) : plain(404)
}
