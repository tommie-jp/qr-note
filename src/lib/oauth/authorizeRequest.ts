// 認可の要求 (/oauth/authorize?…) を確かめる (docs/138-MCP対応計画.md §3-2)。
//
// 同意の画面 (表示) と「許可 / 拒否」の口 (POST) が同じ判定を通す。画面で通った
// 値をそのまま信じず、押されたときにもう一度確かめる (POST の本文は書き換えられる)。
//
// 失敗しても**届け先へ送り返さない**。届け先が確かめられていない段階で送ると、
// 好きな URL へ飛ばす踏み台になる (RFC 6749 §4.1.2.1)。画面に理由を出して止める
import { isValidCodeChallenge } from './pkce'
import { GRANTABLE_SCOPES, OFFLINE_SCOPE } from './metadata'
import { isAllowedRedirectUri, matchesRegisteredRedirectUri } from './redirectUri'
import type { OAuthClientRecord } from './store'

export interface AuthorizeRequest {
  clientId: string
  clientName: string
  // 登録された時刻。同意の画面に出す (自分で接続を足した直後かを確かめる手がかり)
  registeredAt: Date
  redirectUri: string
  // 届け先のホスト名。同意の画面に出す (Claude の作法)
  redirectHost: string
  state: string | null
  codeChallenge: string
  scope: string
}

export interface AuthorizeDeps {
  findClient: (clientId: string) => Promise<OAuthClientRecord | null>
  resourceUrl: string
  extraRedirectUris: readonly string[]
}

export type AuthorizeCheck =
  | { readonly ok: true; readonly request: AuthorizeRequest }
  | { readonly ok: false; readonly message: string }

const MAX_STATE_LENGTH = 1024
const KNOWN_SCOPES = new Set([...GRANTABLE_SCOPES, OFFLINE_SCOPE])

function fail(message: string): AuthorizeCheck {
  return { ok: false, message }
}

const scopeList = (scope: string | null): string[] => (scope ?? '').split(/\s+/).filter((s) => s !== '')

// 渡す権限。求められた物だけを渡し、何も指していなければ全部 (同意の画面に出る)。
// offline_access の有無に依らずリフレッシュトークンは出す (Claude は付けてくる)
function grantedScope(requested: string | null): string {
  const asked = new Set(scopeList(requested))
  const picked = GRANTABLE_SCOPES.filter((scope) => asked.has(scope))
  return (picked.length > 0 ? picked : GRANTABLE_SCOPES).join(' ')
}

// resource (RFC 8707) は任意。来たら MCP の口と一致すること (末尾の / は許す)
function resourceMatches(resource: string | null, expected: string): boolean {
  return resource === null || resource.replace(/\/$/, '') === expected
}

// 届け先以外の値を確かめる。だめなら理由、よければ null
function checkParams(get: (name: string) => string | null, resourceUrl: string): string | null {
  if (get('response_type') !== 'code') {
    return 'response_type は code だけを受け付けます'
  }
  if (get('code_challenge_method') !== 'S256' || !isValidCodeChallenge(get('code_challenge') ?? '')) {
    return 'PKCE (S256) が付いていません'
  }
  const state = get('state')
  if (state !== null && state.length > MAX_STATE_LENGTH) {
    return 'state が長すぎます'
  }
  if (!resourceMatches(get('resource'), resourceUrl)) {
    return '接続先 (resource) がこのサイトの MCP の口と違います'
  }
  if (scopeList(get('scope')).some((s) => !KNOWN_SCOPES.has(s))) {
    return '知らない権限 (scope) を求められました'
  }
  return null
}

export async function checkAuthorizeRequest(
  get: (name: string) => string | null,
  deps: AuthorizeDeps,
): Promise<AuthorizeCheck> {
  const clientId = get('client_id') ?? ''
  const redirectUri = get('redirect_uri') ?? ''
  const client = clientId === '' ? null : await deps.findClient(clientId)
  if (client === null) {
    return fail('接続を申し込んだアプリが登録されていません。Claude の設定から接続をやり直してください')
  }
  // 許可リストは登録のときにも見ているが、env を絞った後に残った古い登録を通さない
  if (!isAllowedRedirectUri(redirectUri, deps.extraRedirectUris)) {
    return fail('戻り先の URL が許可されていません')
  }
  if (!matchesRegisteredRedirectUri(client.redirectUris, redirectUri)) {
    return fail('戻り先の URL が登録の内容と違います')
  }
  const paramError = checkParams(get, deps.resourceUrl)
  if (paramError !== null) {
    return fail(paramError)
  }
  const codeChallenge = get('code_challenge') ?? ''
  const state = get('state')
  return {
    ok: true,
    request: {
      clientId,
      clientName: client.clientName,
      registeredAt: client.createdAt,
      redirectUri,
      redirectHost: new URL(redirectUri).hostname,
      state,
      codeChallenge,
      scope: grantedScope(get('scope')),
    },
  }
}

// 届け先へ code (または error) を載せた URL。iss (RFC 9207) も付ける
export function redirectWith(
  request: Pick<AuthorizeRequest, 'redirectUri' | 'state'>,
  issuer: string,
  params: Record<string, string>,
): string {
  const url = new URL(request.redirectUri)
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value)
  }
  if (request.state !== null) {
    url.searchParams.set('state', request.state)
  }
  url.searchParams.set('iss', issuer)
  return url.toString()
}
