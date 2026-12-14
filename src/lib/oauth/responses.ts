// OAuth の口の応答 (docs/138-MCP対応計画.md §3)。
//
// **API の封筒 ({ success, data, error }) は使わない。** 相手は Claude のサーバで、
// RFC 6749 / 7591 / 8414 の形 ({ error, error_description } など) で読む。
// どれも Cache-Control: no-store (トークンが中間に持たれないように。RFC 6749 §5.1)
import { NextResponse } from 'next/server'

const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }

export function oauthJson(body: unknown, status = 200, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } })
}

export type OAuthErrorCode =
  | 'invalid_request'
  | 'invalid_client'
  | 'invalid_grant'
  | 'unauthorized_client'
  | 'unsupported_grant_type'
  | 'invalid_scope'
  | 'invalid_redirect_uri'
  | 'invalid_client_metadata'
  | 'access_denied'

export function oauthError(
  error: OAuthErrorCode,
  description: string,
  status = 400,
): NextResponse {
  return oauthJson({ error, error_description: description }, status)
}

// MCP と OAuth の口を閉じているとき (MCP_ENABLED が無い・デモ)。
// 「このサイトにその口は無い」と同じ 404 にして、口の有無を外へ出さない
export function oauthDisabled(): NextResponse {
  return new NextResponse(null, { status: 404, headers: NO_STORE })
}
