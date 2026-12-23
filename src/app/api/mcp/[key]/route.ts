// POST /api/mcp/<鍵> — Claude から QR ノートを読み書きする MCP の口 (docs/138 §4)。
// ノートのツールと、モジュール (予定) のツールをここで束ねる。
//
// 門番 (proxy) は素通しし (lib/oauth/paths.ts)、ここで URL の鍵と Bearer を確かめる。
// セッション Cookie では通さない (lib/oauth/bearer.ts)。MCP_ENABLED=1 で
// ないとき・デモ・鍵が違うときは 404 (口が無いのと同じ)。緊急停止中は 503。
// 来た要求と呼んだツールは記録する (docs/142)
import { mergeMcpEvent } from '@/lib/mcp/audit/eventStore'
import { auditSession } from '@/lib/mcp/audit/record'
import { requestIp } from '@/lib/mcp/audit/source'
import { readMcpStopped } from '@/lib/mcp/control/state'
import { gateTools } from '@/lib/mcp/control/toolGate'
import { handleMcpMethodNotAllowed, handleMcpPost, type McpSession } from '@/lib/mcp/http'
import { noteToolset } from '@/lib/mcp/notes/toolset'
import { grantedToolsets } from '@/lib/mcp/toolset'
import { isMcpEnabled, oauthIssuer } from '@/lib/oauth/config'
import { findAccessToken, isExpiredAccessToken, type AccessTokenOwner } from '@/lib/oauth/store'
import { onlyTokensOf } from '@/lib/oauth/urlKey'
import { mcpUrlKeyOwner } from '@/lib/oauth/urlKeyStore'
import { MODULE_MCP_TOOLSETS } from '@/modules/mcpToolsets'

const TOOLSETS = [noteToolset, ...MODULE_MCP_TOOLSETS]

const SERVER_INFO = { name: 'qr-note', title: 'QR Note', version: '1.1.0' }
const STOPPED_RETRY_SECONDS = 300

interface RouteContext {
  params: Promise<{ key: string }>
}

// その URL の持ち主。口が閉じているときは鍵を引かずに null (404)
const keyOwnerOf = async (key: string): Promise<string | null> => (isMcpEnabled() ? mcpUrlKeyOwner(key) : null)

function sessionFor(owner: AccessTokenOwner, issuer: string, ip: string): McpSession<null> {
  const granted = grantedToolsets(TOOLSETS, owner.scope)
  const audit = auditSession(owner, ip)
  return {
    tools: gateTools(
      granted.flatMap((toolset) => toolset.tools(issuer)),
      audit.gate,
    ),
    info: { ...SERVER_INFO, instructions: granted.map((toolset) => toolset.instructions).join('\n\n') },
    context: null,
    received: async (method) => {
      if (method === 'initialize') {
        await audit.connected()
      }
    },
  }
}

// 緊急停止中は、鍵を知る相手にだけ「今は使えない」と返す
async function stoppedResponse(userName: string, ip: string): Promise<Response> {
  await mergeMcpEvent({ kind: 'stopped_call', userName, ip, ok: false })
  return new Response(JSON.stringify({ error: 'temporarily_unavailable' }), {
    status: 503,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'retry-after': String(STOPPED_RETRY_SECONDS),
    },
  })
}

// 通らないトークンの記録。期限切れは更新の前のふつうの出来事なので残さない
async function recordInvalidToken(token: string | null, userName: string, ip: string): Promise<void> {
  if (token !== null && (await isExpiredAccessToken(token).catch(() => false))) {
    return
  }
  await mergeMcpEvent({ kind: 'auth_fail', userName, ip, ok: false, detail: '知らないか無効なトークン' })
}

export async function POST(request: Request, { params }: RouteContext): Promise<Response> {
  const { key } = await params
  const issuer = oauthIssuer()
  const ip = requestIp(request.headers)
  const keyOwner = await keyOwnerOf(key)
  if (keyOwner === null && isMcpEnabled()) {
    await mergeMcpEvent({ kind: 'bad_key', userName: '', ip, ok: false })
  }
  if (keyOwner !== null && (await readMcpStopped(keyOwner))) {
    return stoppedResponse(keyOwner, ip)
  }
  return handleMcpPost<null>(request, {
    enabled: keyOwner !== null,
    issuer,
    urlKey: key,
    findAccessToken: onlyTokensOf(keyOwner, findAccessToken),
    onInvalidToken: (token) => recordInvalidToken(token, keyOwner ?? '', ip),
    open: (owner) => sessionFor(owner, issuer, ip),
  })
}

// サーバから押し出す流れ (SSE) もセッションも持たない
async function methodNotAllowed(_request: Request, { params }: RouteContext): Promise<Response> {
  return handleMcpMethodNotAllowed((await keyOwnerOf((await params).key)) !== null)
}

export const GET = methodNotAllowed
export const DELETE = methodNotAllowed
