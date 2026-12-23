import { describe, expect, test, vi } from 'vitest'
import type { CodeGrant } from './codeStore'
import type { IssuedTokens } from './store'
import { handleTokenRequest, type TokenDeps } from './tokenEndpoint'

const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const RESOURCE = 'https://qr.tommie.jp/api/mcp'

const GRANT: CodeGrant = {
  clientId: 'client-1',
  redirectUri: REDIRECT,
  codeChallenge: CHALLENGE,
  userName: 'tommie',
  scope: 'calendar',
}

const TOKENS: IssuedTokens = {
  grantId: 'grant-1',
  userName: 'tommie',
  accessToken: 'access',
  refreshToken: 'refresh',
  expiresInSeconds: 3600,
  scope: 'calendar',
}

function deps(overrides: Partial<TokenDeps> = {}): TokenDeps {
  return {
    consumeCode: vi.fn(() => GRANT),
    findClient: vi.fn(async () => ({
      clientId: 'client-1',
      clientName: 'Claude',
      redirectUris: [REDIRECT],
      createdAt: new Date(0),
    })),
    issueTokens: vi.fn(async () => TOKENS),
    rotateRefreshToken: vi.fn(async () => TOKENS),
    resourceUrlOf: async () => RESOURCE,
    ...overrides,
  }
}

function codeForm(overrides: Record<string, string> = {}): URLSearchParams {
  return new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: 'client-1',
    code: 'the-code',
    code_verifier: VERIFIER,
    redirect_uri: REDIRECT,
    resource: RESOURCE,
    ...overrides,
  })
}

describe('handleTokenRequest (authorization_code)', () => {
  test('正しいコードと verifier ならトークンの組を返す', async () => {
    const d = deps()
    const response = await handleTokenRequest(codeForm(), null, d)

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({
      access_token: 'access',
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: 'refresh',
      scope: 'calendar',
    })
    expect(d.consumeCode).toHaveBeenCalledWith('the-code')
    expect(d.issueTokens).toHaveBeenCalledWith({ clientId: 'client-1', userName: 'tommie', scope: 'calendar' })
  })

  test('verifier が違えば invalid_grant', async () => {
    const response = await handleTokenRequest(codeForm({ code_verifier: 'x'.repeat(43) }), null, deps())
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'invalid_grant' })
  })

  test.each([
    ['client_id が違う', { client_id: 'other' }],
    ['redirect_uri が違う', { redirect_uri: 'http://localhost:1/callback' }],
  ])('%s なら invalid_grant', async (_label, form) => {
    const response = await handleTokenRequest(codeForm(form), null, deps())
    expect(await response.json()).toMatchObject({ error: 'invalid_grant' })
  })

  test('使い切ったコードは invalid_grant', async () => {
    const response = await handleTokenRequest(codeForm(), null, deps({ consumeCode: () => null }))
    expect(await response.json()).toMatchObject({ error: 'invalid_grant' })
  })

  test('resource が MCP の口と違えば invalid_grant', async () => {
    const response = await handleTokenRequest(codeForm({ resource: 'https://evil.example/mcp' }), null, deps())
    expect(await response.json()).toMatchObject({ error: 'invalid_grant' })
  })

  test('client_id は Basic でも受ける', async () => {
    const form = codeForm()
    form.delete('client_id')
    const basic = `Basic ${Buffer.from('client-1:').toString('base64')}`
    const response = await handleTokenRequest(form, basic, deps())
    expect(response.status).toBe(200)
  })

  test('client_id が無ければ invalid_client', async () => {
    const form = codeForm()
    form.delete('client_id')
    const response = await handleTokenRequest(form, null, deps())
    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({ error: 'invalid_client' })
  })
})

describe('handleTokenRequest (refresh_token)', () => {
  test('入れ替えたトークンを返す', async () => {
    const d = deps()
    const form = new URLSearchParams({ grant_type: 'refresh_token', client_id: 'client-1', refresh_token: 'old' })
    const response = await handleTokenRequest(form, null, d)
    expect(response.status).toBe(200)
    expect(d.rotateRefreshToken).toHaveBeenCalledWith('old', 'client-1')
  })

  test('使えないリフレッシュトークンは invalid_grant', async () => {
    const form = new URLSearchParams({ grant_type: 'refresh_token', client_id: 'client-1', refresh_token: 'old' })
    const response = await handleTokenRequest(form, null, deps({ rotateRefreshToken: async () => null }))
    expect(await response.json()).toMatchObject({ error: 'invalid_grant' })
  })
})

test('知らない grant_type は unsupported_grant_type', async () => {
  const form = new URLSearchParams({ grant_type: 'password', client_id: 'client-1' })
  const response = await handleTokenRequest(form, null, deps())
  expect(await response.json()).toMatchObject({ error: 'unsupported_grant_type' })
})
