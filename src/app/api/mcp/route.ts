// POST /api/mcp — Claude から QR ノートを読み書きする MCP の口 (docs/138 §4)。
// ノートのツールと、モジュール (予定) のツールをここで束ねる。
//
// 門番 (proxy) は素通しし (lib/oauth/paths.ts)、ここで Bearer を確かめる。
// セッション Cookie では通さない (lib/oauth/bearer.ts)。MCP_ENABLED=1 で
// ないとき・デモでは 404 (口が無いのと同じ)
import { handleMcpMethodNotAllowed, handleMcpPost } from '@/lib/mcp/http'
import { noteToolset } from '@/lib/mcp/notes/toolset'
import { grantedToolsets } from '@/lib/mcp/toolset'
import { isMcpEnabled, oauthIssuer } from '@/lib/oauth/config'
import { findAccessToken } from '@/lib/oauth/store'
import { MODULE_MCP_TOOLSETS } from '@/modules/mcpToolsets'

const TOOLSETS = [noteToolset, ...MODULE_MCP_TOOLSETS]

const SERVER_INFO = { name: 'qr-note', title: 'QR Note', version: '1.1.0' }

export async function POST(request: Request): Promise<Response> {
  const issuer = oauthIssuer()
  return handleMcpPost<null>(request, {
    enabled: isMcpEnabled(),
    issuer,
    findAccessToken,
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
export function GET(): Response {
  return handleMcpMethodNotAllowed(isMcpEnabled())
}

export function DELETE(): Response {
  return handleMcpMethodNotAllowed(isMcpEnabled())
}
