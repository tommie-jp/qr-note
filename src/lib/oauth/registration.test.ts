import { describe, expect, test, vi } from 'vitest'
import { handleRegistration, type RegistrationDeps } from './registration'

const NOW = new Date('2026-12-14T00:00:00Z')

function deps(): RegistrationDeps {
  return {
    registerClient: vi.fn(async (clientName: string, redirectUris: string[]) => ({
      clientId: 'new-client',
      clientName,
      redirectUris,
    })),
    extraRedirectUris: [],
    now: () => NOW,
  }
}

describe('handleRegistration', () => {
  test('Claude の届け先なら公開クライアントとして登録する', async () => {
    const d = deps()
    const response = await handleRegistration(
      {
        client_name: 'Claude',
        redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
        token_endpoint_auth_method: 'client_secret_post',
      },
      d,
    )
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({
      client_id: 'new-client',
      client_id_issued_at: NOW.getTime() / 1000,
      client_name: 'Claude',
      redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    })
  })

  test('許可リストに無い届け先は断る', async () => {
    const d = deps()
    const response = await handleRegistration({ redirect_uris: ['https://evil.example/cb'] }, d)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'invalid_redirect_uri' })
    expect(d.registerClient).not.toHaveBeenCalled()
  })

  test.each([
    ['本文が無い', null],
    ['redirect_uris が無い', {}],
    ['redirect_uris が空', { redirect_uris: [] }],
    ['redirect_uris に文字列でない物', { redirect_uris: [1] }],
  ])('%s なら断る', async (_label, body) => {
    const response = await handleRegistration(body, deps())
    expect(response.status).toBe(400)
  })

  test('名前の制御文字は落とし、無ければ既定の名前', async () => {
    const d = deps()
    await handleRegistration({ client_name: '\u0007', redirect_uris: ['http://localhost:1/callback'] }, d)
    expect(d.registerClient).toHaveBeenCalledWith('MCP クライアント', ['http://localhost:1/callback'])
  })
})
