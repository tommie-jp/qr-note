// 保護リソース (MCP の口) のメタデータ (RFC 9728。docs/138-MCP対応計画.md §3-5)。
// MCP の口の 401 が WWW-Authenticate でここを指す
import type { NextResponse } from 'next/server'
import { isMcpEnabled, oauthIssuer } from '@/lib/oauth/config'
import { protectedResourceMetadata } from '@/lib/oauth/metadata'
import { oauthDisabled, oauthJson } from '@/lib/oauth/responses'

export function GET(): NextResponse {
  return isMcpEnabled() ? oauthJson(protectedResourceMetadata(oauthIssuer())) : oauthDisabled()
}
