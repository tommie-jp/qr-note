// 保護リソース (MCP の口) のメタデータ (RFC 9728。docs/138-MCP対応計画.md §3-5)。
// MCP の口の 401 が WWW-Authenticate でここを指す。
//
// **MCP のパスを鍵まで後ろに付けた場所にだけ置く** (RFC 9728 §3.1)。中身に鍵が
// 載るので、鍵を知らない相手には 404
import type { NextResponse } from 'next/server'
import { isMcpEnabled, oauthIssuer } from '@/lib/oauth/config'
import { protectedResourceMetadata } from '@/lib/oauth/metadata'
import { oauthDisabled, oauthJson } from '@/lib/oauth/responses'
import { mcpUrlKeyOwner } from '@/lib/oauth/urlKeyStore'

export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }): Promise<NextResponse> {
  const { key } = await params
  return isMcpEnabled() && (await mcpUrlKeyOwner(key)) !== null
    ? oauthJson(protectedResourceMetadata(oauthIssuer(), key))
    : oauthDisabled()
}
