// 認可サーバのメタデータ (RFC 8414。docs/138-MCP対応計画.md §3-5)
import type { NextResponse } from 'next/server'
import { isMcpEnabled, oauthIssuer } from '@/lib/oauth/config'
import { authorizationServerMetadata } from '@/lib/oauth/metadata'
import { oauthDisabled, oauthJson } from '@/lib/oauth/responses'

export function GET(): NextResponse {
  return isMcpEnabled() ? oauthJson(authorizationServerMetadata(oauthIssuer())) : oauthDisabled()
}
