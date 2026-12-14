// POST /api/mcp — Claude から予定を読み書きする MCP の口 (docs/138-MCP対応計画.md §4)。
// src/app/api/mcp/route.ts はこれを再輸出するだけ (モジュールの境界)。
//
// 門番 (proxy) は素通しし (lib/oauth/paths.ts)、ここで Bearer を確かめる。
// セッション Cookie では通さない (lib/oauth/bearer.ts)。MCP_ENABLED=1 で
// ないとき・デモでは 404 (口が無いのと同じ)
import { handleMcpMethodNotAllowed, handleMcpPost } from '@/lib/mcp/http'
import { isMcpEnabled, oauthIssuer } from '@/lib/oauth/config'
import { findAccessToken } from '@/lib/oauth/store'
import { calendarRepo } from '../../mcp/repo'
import { CALENDAR_SERVER_INSTRUCTIONS, CALENDAR_TOOLS, type CalendarToolContext } from '../../mcp/tools'

const SERVER_INFO = {
  name: 'qr-note-calendar',
  title: 'QR Note の予定',
  version: '1.0.0',
  instructions: CALENDAR_SERVER_INSTRUCTIONS,
}

export async function POST(request: Request): Promise<Response> {
  const issuer = oauthIssuer()
  return handleMcpPost<CalendarToolContext>(request, {
    enabled: isMcpEnabled(),
    issuer,
    tools: CALENDAR_TOOLS,
    info: SERVER_INFO,
    findAccessToken,
    makeContext: () => ({ repo: calendarRepo, now: () => new Date(), origin: issuer }),
  })
}

// サーバから押し出す流れ (SSE) もセッションも持たない
export function GET(): Response {
  return handleMcpMethodNotAllowed(isMcpEnabled())
}

export function DELETE(): Response {
  return handleMcpMethodNotAllowed(isMcpEnabled())
}
