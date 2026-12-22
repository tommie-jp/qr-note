import { describe, expect, test } from 'vitest'
import { checkAuthorizeRequest, redirectWith, type AuthorizeDeps } from './authorizeRequest'

const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
const RESOURCE = 'https://qr.tommie.jp/api/mcp'
const REGISTERED_AT = new Date('2026-12-14T02:55:00Z')

const DEPS: AuthorizeDeps = {
  findClient: async (clientId) =>
    clientId === 'client-1'
      ? { clientId, clientName: 'Claude', redirectUris: [REDIRECT], createdAt: REGISTERED_AT }
      : null,
  resourceUrl: RESOURCE,
  extraRedirectUris: [],
}

function params(overrides: Record<string, string | null> = {}): (name: string) => string | null {
  const values: Record<string, string | null> = {
    client_id: 'client-1',
    redirect_uri: REDIRECT,
    response_type: 'code',
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    state: 'xyz',
    scope: 'calendar offline_access',
    resource: RESOURCE,
    ...overrides,
  }
  return (name) => values[name] ?? null
}

describe('checkAuthorizeRequest', () => {
  test('正しい要求なら届け先のホストと渡す権限を返す', async () => {
    const check = await checkAuthorizeRequest(params(), DEPS)
    expect(check).toEqual({
      ok: true,
      request: {
        clientId: 'client-1',
        clientName: 'Claude',
        registeredAt: REGISTERED_AT,
        redirectUri: REDIRECT,
        redirectHost: 'claude.ai',
        state: 'xyz',
        codeChallenge: CHALLENGE,
        scope: 'calendar',
      },
    })
  })

  test('resource と scope は省いてよい', async () => {
    const check = await checkAuthorizeRequest(params({ resource: null, scope: null }), DEPS)
    expect(check.ok).toBe(true)
  })

  test.each([
    ['calendar notes offline_access', 'calendar notes'],
    ['notes calendar', 'calendar notes'],
    ['notes', 'notes'],
    ['offline_access', 'calendar notes'],
    [null, 'calendar notes'],
  ])('求める権限が %s なら渡すのは %s', async (scope, granted) => {
    const check = await checkAuthorizeRequest(params({ scope }), DEPS)
    expect(check.ok && check.request.scope).toBe(granted)
  })

  test('resource の末尾の / は許す', async () => {
    const check = await checkAuthorizeRequest(params({ resource: `${RESOURCE}/` }), DEPS)
    expect(check.ok).toBe(true)
  })

  test.each([
    ['登録されていないクライアント', { client_id: 'nope' }],
    ['登録と違う届け先', { redirect_uri: 'http://localhost:1/callback' }],
    ['許可されていない届け先', { redirect_uri: 'https://evil.example/cb' }],
    ['response_type が token', { response_type: 'token' }],
    ['PKCE が plain', { code_challenge_method: 'plain' }],
    ['PKCE が無い', { code_challenge: null }],
    ['resource が別の口', { resource: 'https://evil.example/mcp' }],
    ['知らない scope', { scope: 'calendar admin' }],
    ['state が長すぎる', { state: 'x'.repeat(1025) }],
  ])('%s は断る', async (_label, overrides) => {
    const check = await checkAuthorizeRequest(params(overrides), DEPS)
    expect(check.ok).toBe(false)
  })
})

describe('redirectWith', () => {
  test('code と state と iss を載せる', () => {
    const url = new URL(redirectWith({ redirectUri: REDIRECT, state: 'xyz' }, 'https://qr.tommie.jp', { code: 'c' }))
    expect(url.origin + url.pathname).toBe(REDIRECT)
    expect(url.searchParams.get('code')).toBe('c')
    expect(url.searchParams.get('state')).toBe('xyz')
    expect(url.searchParams.get('iss')).toBe('https://qr.tommie.jp')
  })

  test('state が無ければ載せない', () => {
    const url = new URL(redirectWith({ redirectUri: REDIRECT, state: null }, 'https://qr.tommie.jp', { error: 'access_denied' }))
    expect(url.searchParams.has('state')).toBe(false)
    expect(url.searchParams.get('error')).toBe('access_denied')
  })
})
