import { describe, expect, test, vi } from 'vitest'
import type { AccessTokenOwner } from '../oauth/store'
import { handleMcpMethodNotAllowed, handleMcpPost, type McpHttpDeps } from './http'
import type { McpTool } from './types'

const ISSUER = 'https://qr.tommie.jp'
const OWNER: AccessTokenOwner = { userName: 'tommie', clientId: 'c', scope: 'calendar', grantId: 'g' }

const whoami: McpTool<{ user: string }> = {
  name: 'whoami',
  title: '誰',
  description: '',
  inputSchema: { type: 'object' },
  run: async (_args, ctx) => ({ user: ctx.user }),
}

function deps(overrides: Partial<McpHttpDeps<{ user: string }>> = {}): McpHttpDeps<{ user: string }> {
  return {
    enabled: true,
    issuer: ISSUER,
    urlKey: 'k'.repeat(64),
    findAccessToken: vi.fn(async (token: string) => (token === 'good' ? OWNER : null)),
    open: (owner) => ({
      tools: [whoami],
      info: { name: 't', title: 't', version: '1', instructions: '' },
      context: { user: owner.userName },
    }),
    ...overrides,
  }
}

function post(body: unknown, headers: Record<string, string> = { authorization: 'Bearer good' }): Request {
  return new Request(`${ISSUER}/api/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('handleMcpPost', () => {
  test('Bearer が正しければツールを呼べる', async () => {
    const response = await handleMcpPost(
      post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'whoami' } }),
      deps(),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/json')
    const body = await response.json()
    expect(body.result.structuredContent).toEqual({ user: 'tommie' })
  })

  test('トークンが無ければ 401 と保護リソースの在りか', async () => {
    const response = await handleMcpPost(post({ jsonrpc: '2.0', id: 1, method: 'ping' }, {}), deps())
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="https://qr.tommie.jp/.well-known/oauth-protected-resource/api/mcp/${'k'.repeat(64)}", scope="calendar notes"`,
    )
  })

  test('使えないトークンなら 401 と invalid_token', async () => {
    const response = await handleMcpPost(
      post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { authorization: 'Bearer bad' }),
      deps(),
    )
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toContain('error="invalid_token"')
  })

  test('通らないトークンは知らせ、トークンが無いだけのときは知らせない', async () => {
    const onInvalidToken = vi.fn(async () => {})

    await handleMcpPost(post({ jsonrpc: '2.0', id: 1, method: 'ping' }, {}), deps({ onInvalidToken }))
    expect(onInvalidToken).not.toHaveBeenCalled()

    await handleMcpPost(
      post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { authorization: 'Bearer bad' }),
      deps({ onInvalidToken }),
    )
    expect(onInvalidToken).toHaveBeenCalledTimes(1)
    expect(onInvalidToken).toHaveBeenCalledWith('bad')
  })

  test('認証を通った要求の手続き名を知らせる', async () => {
    const received = vi.fn(async () => {})
    const open = deps().open

    await handleMcpPost(
      post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      deps({ open: (owner) => ({ ...open(owner), received }) }),
    )

    expect(received).toHaveBeenCalledWith('initialize')
  })

  test('セッションの Cookie だけでは通さない', async () => {
    const response = await handleMcpPost(
      post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { cookie: 'qr_session=abc' }),
      deps(),
    )
    expect(response.status).toBe(401)
  })

  test('閉じているときは 404 (口が無いのと同じ)', async () => {
    const d = deps({ enabled: false })
    const response = await handleMcpPost(post({ jsonrpc: '2.0', id: 1, method: 'ping' }), d)
    expect(response.status).toBe(404)
    expect(d.findAccessToken).not.toHaveBeenCalled()
  })

  test('よそのページからの呼び出し (Origin) は断る', async () => {
    const response = await handleMcpPost(
      post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { authorization: 'Bearer good', origin: 'https://evil.example' }),
      deps(),
    )
    expect(response.status).toBe(403)
  })

  test('通知は 202 で本文なし', async () => {
    const response = await handleMcpPost(post({ jsonrpc: '2.0', method: 'notifications/initialized' }), deps())
    expect(response.status).toBe(202)
    expect(await response.text()).toBe('')
  })

  test('JSON でなければ Parse error', async () => {
    const response = await handleMcpPost(post('{'), deps())
    expect(response.status).toBe(400)
    expect((await response.json()).error.code).toBe(-32700)
  })

  test('一括 (配列) は断る', async () => {
    const response = await handleMcpPost(post([{ jsonrpc: '2.0', id: 1, method: 'ping' }]), deps())
    expect(response.status).toBe(400)
  })

  test('知らない MCP-Protocol-Version は 400', async () => {
    const response = await handleMcpPost(
      post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { authorization: 'Bearer good', 'mcp-protocol-version': '1999-01-01' }),
      deps(),
    )
    expect(response.status).toBe(400)
  })

  test('大きすぎる本文は 413', async () => {
    const response = await handleMcpPost(post({ pad: 'x'.repeat(70 * 1024) }), deps())
    expect(response.status).toBe(413)
  })
})

test('GET と DELETE は 405 (閉じていれば 404)', () => {
  expect(handleMcpMethodNotAllowed(true).status).toBe(405)
  expect(handleMcpMethodNotAllowed(false).status).toBe(404)
})
