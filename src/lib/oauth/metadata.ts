// OAuth のメタデータ (docs/138-MCP対応計画.md §3-5)。純関数。
//
//   認可サーバ (RFC 8414)   … どこで同意し、どこでトークンを引き換えるか
//   保護リソース (RFC 9728) … MCP の口はどの認可サーバを信じるか
//
// Claude は保護リソースの resource が MCP の URL と**完全一致**することを求める
// (パスまで)。authorization_servers は先頭の 1 つしか見ない
import {
  mcpKeyPath,
  OAUTH_AUTHORIZE_PATH,
  OAUTH_REGISTER_PATH,
  OAUTH_TOKEN_PATH,
  PROTECTED_RESOURCE_METADATA_MCP_PATH,
} from './paths'

// 権限は 2 つ: 予定 (#予定 のノートだけ) と、すべてのノート。offline_access を
// 並べると Claude はリフレッシュトークンを求めて付け足す (無くても出すが、作法に合わせる)
export const CALENDAR_SCOPE = 'calendar'
export const NOTES_SCOPE = 'notes'
// 同意の画面で渡せる権限 (渡す順)
export const GRANTABLE_SCOPES: readonly string[] = [CALENDAR_SCOPE, NOTES_SCOPE]
export const OFFLINE_SCOPE = 'offline_access'

export function authorizationServerMetadata(issuer: string): Record<string, unknown> {
  return {
    issuer,
    authorization_endpoint: `${issuer}${OAUTH_AUTHORIZE_PATH}`,
    token_endpoint: `${issuer}${OAUTH_TOKEN_PATH}`,
    registration_endpoint: `${issuer}${OAUTH_REGISTER_PATH}`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    // 動的登録したクライアントは秘密を持たない公開クライアント (PKCE で守る)。
    // client_id_metadata_document_supported は出さない — Claude は動的登録へ倒れる
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [...GRANTABLE_SCOPES, OFFLINE_SCOPE],
  }
}

export function protectedResourceMetadata(issuer: string, urlKey: string): Record<string, unknown> {
  return {
    resource: `${issuer}${mcpKeyPath(urlKey)}`,
    authorization_servers: [issuer],
    scopes_supported: GRANTABLE_SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: 'QR Note',
  }
}

// 401 に付ける WWW-Authenticate。Claude はここの resource_metadata を辿って
// 認可サーバを見つける
export function bearerChallenge(issuer: string, urlKey: string, error?: 'invalid_token'): string {
  const metadataUrl = `${issuer}${PROTECTED_RESOURCE_METADATA_MCP_PATH}/${urlKey}`
  const parts = [`resource_metadata="${metadataUrl}"`, `scope="${GRANTABLE_SCOPES.join(' ')}"`]
  if (error !== undefined) {
    parts.push(`error="${error}"`)
  }
  return `Bearer ${parts.join(', ')}`
}
