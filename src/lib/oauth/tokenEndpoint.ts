// トークンの口 (POST /api/oauth/token) の本体 (docs/138-MCP対応計画.md §3-4)。
//
// 受けるのは application/x-www-form-urlencoded (RFC 6749 §4.1.3)。JSON だけを
// 受けると Claude の交換が 415 で落ちる。
//
//   authorization_code … 認可コード + PKCE の verifier を、トークンの組に替える
//   refresh_token      … リフレッシュトークンを入れ替える (古いほうは使えなくなる)
//
// 依存 (コードの控え・DB) は引数で受け取り、ここはテストで表を回せる形にする
import type { NextResponse } from 'next/server'
import type { CodeGrant } from './codeStore'
import { verifyCodeVerifier } from './pkce'
import { oauthError, oauthJson } from './responses'
import type { IssuedTokens, OAuthClientRecord, TokenGrant } from './store'

export interface TokenDeps {
  consumeCode: (code: string) => CodeGrant | null
  findClient: (clientId: string) => Promise<OAuthClientRecord | null>
  issueTokens: (grant: TokenGrant) => Promise<IssuedTokens>
  rotateRefreshToken: (refreshToken: string, clientId: string) => Promise<IssuedTokens | null>
  // 認可した利用者の MCP の URL (鍵まで)
  resourceUrlOf: (userName: string) => Promise<string>
}

function tokenResponse(tokens: IssuedTokens): NextResponse {
  return oauthJson({
    access_token: tokens.accessToken,
    token_type: 'Bearer',
    expires_in: tokens.expiresInSeconds,
    refresh_token: tokens.refreshToken,
    scope: tokens.scope,
  })
}

// 公開クライアントは client_id を本文に載せる。Basic で来たら (秘密は空) そちらも読む
function clientIdOf(form: URLSearchParams, authorization: string | null): string | null {
  const fromBody = form.get('client_id')
  if (fromBody !== null && fromBody !== '') {
    return fromBody
  }
  if (authorization?.toLowerCase().startsWith('basic ')) {
    try {
      const decoded = Buffer.from(authorization.slice(6).trim(), 'base64').toString('utf8')
      const id = decodeURIComponent(decoded.split(':')[0] ?? '')
      return id === '' ? null : id
    } catch {
      return null
    }
  }
  return null
}

async function exchangeCode(form: URLSearchParams, clientId: string, deps: TokenDeps): Promise<NextResponse> {
  const code = form.get('code') ?? ''
  const verifier = form.get('code_verifier') ?? ''
  const redirectUri = form.get('redirect_uri') ?? ''
  if (code === '' || verifier === '') {
    return oauthError('invalid_request', 'code と code_verifier が要ります')
  }
  // 当たっても外れても、このコードはここで使い切る
  const grant = deps.consumeCode(code)
  if (grant === null || grant.clientId !== clientId || grant.redirectUri !== redirectUri) {
    return oauthError('invalid_grant', '認可コードが無効か、期限が切れています')
  }
  if (!verifyCodeVerifier(verifier, grant.codeChallenge)) {
    return oauthError('invalid_grant', 'code_verifier が一致しません')
  }
  const resource = form.get('resource')
  if (resource !== null && resource.replace(/\/$/, '') !== (await deps.resourceUrlOf(grant.userName))) {
    return oauthError('invalid_grant', 'resource がこのサイトの MCP の口と違います')
  }
  if ((await deps.findClient(clientId)) === null) {
    return oauthError('invalid_client', 'クライアントが登録されていません', 401)
  }
  return tokenResponse(
    await deps.issueTokens({ clientId, userName: grant.userName, scope: grant.scope }),
  )
}

async function refresh(form: URLSearchParams, clientId: string, deps: TokenDeps): Promise<NextResponse> {
  const refreshToken = form.get('refresh_token') ?? ''
  if (refreshToken === '') {
    return oauthError('invalid_request', 'refresh_token が要ります')
  }
  const tokens = await deps.rotateRefreshToken(refreshToken, clientId)
  return tokens === null
    ? oauthError('invalid_grant', 'リフレッシュトークンが無効か、期限が切れています')
    : tokenResponse(tokens)
}

export async function handleTokenRequest(
  form: URLSearchParams,
  authorization: string | null,
  deps: TokenDeps,
): Promise<NextResponse> {
  const clientId = clientIdOf(form, authorization)
  if (clientId === null) {
    return oauthError('invalid_client', 'client_id が要ります', 401)
  }
  switch (form.get('grant_type')) {
    case 'authorization_code':
      return exchangeCode(form, clientId, deps)
    case 'refresh_token':
      return refresh(form, clientId, deps)
    default:
      return oauthError('unsupported_grant_type', 'authorization_code と refresh_token だけを受け付けます')
  }
}
