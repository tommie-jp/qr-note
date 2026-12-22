import { describe, expect, test } from 'vitest'
import { readBearerToken, authenticateBearer } from './bearer'
import { authorizationServerMetadata, bearerChallenge, protectedResourceMetadata } from './metadata'

const ISSUER = 'https://qr.tommie.jp'
const KEY = 'a'.repeat(64)

describe('metadata', () => {
  test('保護リソースの resource は MCP の URL と完全一致する', () => {
    expect(protectedResourceMetadata(ISSUER, KEY)).toMatchObject({
      resource: `https://qr.tommie.jp/api/mcp/${KEY}`,
      authorization_servers: [ISSUER],
    })
  })

  test('認可サーバは動的登録と PKCE (S256) と公開クライアントを名乗る', () => {
    expect(authorizationServerMetadata(ISSUER)).toMatchObject({
      issuer: ISSUER,
      authorization_endpoint: 'https://qr.tommie.jp/oauth/authorize',
      token_endpoint: 'https://qr.tommie.jp/api/oauth/token',
      registration_endpoint: 'https://qr.tommie.jp/api/oauth/register',
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['calendar', 'notes', 'offline_access'],
    })
  })

  test('401 の WWW-Authenticate は保護リソースのメタデータを指す', () => {
    expect(bearerChallenge(ISSUER, KEY)).toBe(
      `Bearer resource_metadata="https://qr.tommie.jp/.well-known/oauth-protected-resource/api/mcp/${KEY}", scope="calendar notes"`,
    )
    expect(bearerChallenge(ISSUER, KEY, 'invalid_token')).toContain('error="invalid_token"')
  })
})

describe('bearer', () => {
  test.each([
    ['Bearer abc-DEF_1.2~3', 'abc-DEF_1.2~3'],
    ['bearer abc', 'abc'],
    ['Basic abc', null],
    ['Bearer ', null],
    ['Bearer a b', null],
  ])('%s → %s', (header, token) => {
    expect(readBearerToken(header)).toBe(token)
  })

  test('ヘッダが無ければトークンを引かない', async () => {
    let called = false
    const owner = await authenticateBearer(null, async () => {
      called = true
      return null
    })
    expect(owner).toBeNull()
    expect(called).toBe(false)
  })
})
