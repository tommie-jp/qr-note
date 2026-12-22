// POST /api/mcp/<鍵> — Claude から QR ノートを読み書きする MCP の口 (docs/138 §4)。
// ノートのツールと、モジュール (予定) のツールをここで束ねる。
//
// 門番 (proxy) は素通しし (lib/oauth/paths.ts)、ここで URL の鍵と Bearer を確かめる。
// セッション Cookie では通さない (lib/oauth/bearer.ts)。MCP_ENABLED=1 で
// ないとき・デモ・鍵が違うときは 404 (口が無いのと同じ)
import { handleMcpMethodNotAllowed, handleMcpPost } from '@/lib/mcp/http'
import { noteToolset } from '@/lib/mcp/notes/toolset'
import { grantedToolsets } from '@/lib/mcp/toolset'
import { isMcpEnabled, oauthIssuer } from '@/lib/oauth/config'
import { findAccessToken } from '@/lib/oauth/store'
import { onlyTokensOf } from '@/lib/oauth/urlKey'
import { mcpUrlKeyOwner } from '@/lib/oauth/urlKeyStore'
import { MODULE_MCP_TOOLSETS } from '@/modules/mcpToolsets'

const TOOLSETS = [noteToolset, ...MODULE_MCP_TOOLSETS]

const SERVER_INFO = { name: 'qr-note', title: 'QR Note', version: '1.1.0' }

interface RouteContext {
  params: Promise<{ key: string }>
}

// その URL の持ち主。口が閉じているときは鍵を引かずに null (404)
const keyOwnerOf = async (key: string): Promise<string | null> => (isMcpEnabled() ? mcpUrlKeyOwner(key) : null)

export async function POST(request: Request, { params }: RouteContext): Promise<Response> {
  const { key } = await params
  const issuer = oauthIssuer()
  const keyOwner = await keyOwnerOf(key)
  return handleMcpPost<null>(request, {
    enabled: keyOwner !== null,
    issuer,
    urlKey: key,
    findAccessToken: onlyTokensOf(keyOwner, findAccessToken),
    open: (owner) => {
      const granted = grantedToolsets(TOOLSETS, owner.scope)
      return {
        tools: granted.flatMap((toolset) => toolset.tools(issuer)),
        info: { ...SERVER_INFO, instructions: granted.map((toolset) => toolset.instructions).join('\n\n') },
        context: null,
      }
    },
  })
}

// サーバから押し出す流れ (SSE) もセッションも持たない
async function methodNotAllowed(_request: Request, { params }: RouteContext): Promise<Response> {
  return handleMcpMethodNotAllowed((await keyOwnerOf((await params).key)) !== null)
}

export const GET = methodNotAllowed
export const DELETE = methodNotAllowed
