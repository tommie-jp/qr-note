// 動的クライアント登録 (POST /api/oauth/register。RFC 7591) の本体
// (docs/138-MCP対応計画.md §3-1)。
//
// 誰でも叩ける口なので、**利用者が接続の受付を開いている間だけ**受ける
// (connectWindow.ts)。閉じていれば 403 で、DB にも触らない。受け取るのは届け先
// (redirect_uris) と表示名だけ。届け先は許可リスト (redirectUri.ts) に無ければ断る。認証方式は相手が何を
// 求めても 'none' (公開クライアント) で返す — RFC 7591 §3.2.1 はサーバが値を
// 置き換えて返すことを認めている
import type { NextResponse } from 'next/server'
import { CONNECT_WINDOW_CLOSED_MESSAGE } from './connectWindow'
import { isAllowedRedirectUri } from './redirectUri'
import { oauthError, oauthJson } from './responses'
import type { OAuthClientRecord } from './store'

export interface RegistrationDeps {
  registerClient: (clientName: string, redirectUris: string[]) => Promise<OAuthClientRecord>
  // 誰かの接続の受付が開いているか
  isConnectWindowOpen: () => Promise<boolean>
  extraRedirectUris: readonly string[]
  now: () => Date
}

const MAX_REDIRECT_URIS = 5
const MAX_CLIENT_NAME = 100
const DEFAULT_CLIENT_NAME = 'MCP クライアント'

function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') {
    return DEFAULT_CLIENT_NAME
  }
  // 制御文字を落とす (同意の画面に出す文字列)
  const name = raw.replace(/\p{Cc}/gu, '').trim().slice(0, MAX_CLIENT_NAME)
  return name === '' ? DEFAULT_CLIENT_NAME : name
}

export async function handleRegistration(
  body: Record<string, unknown> | null,
  deps: RegistrationDeps,
): Promise<NextResponse> {
  if (!(await deps.isConnectWindowOpen())) {
    return oauthError('access_denied', CONNECT_WINDOW_CLOSED_MESSAGE, 403)
  }
  if (body === null) {
    return oauthError('invalid_client_metadata', 'JSON のオブジェクトで送ってください')
  }
  const uris = body.redirect_uris
  if (
    !Array.isArray(uris) ||
    uris.length === 0 ||
    uris.length > MAX_REDIRECT_URIS ||
    !uris.every((uri): uri is string => typeof uri === 'string')
  ) {
    return oauthError('invalid_redirect_uri', 'redirect_uris は 1〜5 個の文字列で送ってください')
  }
  const rejected = uris.find((uri) => !isAllowedRedirectUri(uri, deps.extraRedirectUris))
  if (rejected !== undefined) {
    return oauthError('invalid_redirect_uri', `この戻り先は登録できません: ${rejected}`)
  }
  const client = await deps.registerClient(cleanName(body.client_name), [...new Set(uris)])
  return oauthJson(
    {
      client_id: client.clientId,
      client_id_issued_at: Math.floor(deps.now().getTime() / 1000),
      client_name: client.clientName,
      redirect_uris: client.redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    201,
  )
}
