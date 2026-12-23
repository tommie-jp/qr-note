import { beforeEach, describe, expect, test, vi } from 'vitest'

// MCP の緊急停止と読み取り専用の口 (docs/142 §4)。search-queries の route テストと
// 同じ流儀: next/headers とセッションだけを差し替えて、認証の判定は本物を通す
const mocks = vi.hoisted(() => ({
  loggedInAt: new Date(),
  sessionToken: 'valid' as string | null,
  calls: [] as unknown[],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/headers', async () => {
  const { SESSION_COOKIE_NAME } = await import('@/lib/auth/sessionToken')
  return {
    headers: async () => new Headers(),
    cookies: async () => ({
      get: (name: string) =>
        name === SESSION_COOKIE_NAME && mocks.sessionToken !== null
          ? { name, value: mocks.sessionToken }
          : undefined,
    }),
  }
})
vi.mock('@/lib/auth/sessionStore', () => ({
  findActiveSession: async (token: string) =>
    token === 'valid'
      ? { userName: 'tommie', createdAt: mocks.loggedInAt, expiresAt: new Date('2099-01-01') }
      : null,
}))
vi.mock('@/lib/mcp/control/state', () => ({
  setMcpStopped: async (user: string, stopped: boolean) => mocks.calls.push(['stopped', user, stopped]),
  setMcpReadOnly: async (user: string, reason: string | null) => mocks.calls.push(['readOnly', user, reason]),
  markMcpSeen: async (user: string) => mocks.calls.push(['seen', user]),
  readMcpControl: async () => ({ stopped: false, readOnly: null }),
}))
vi.mock('@/lib/mcp/audit/eventStore', () => ({
  logMcpEvent: async (event: { kind: string }) => mocks.calls.push(['log', event.kind]),
}))
vi.mock('@/lib/oauth/connectWindowStore', () => ({
  closeConnectWindow: async () => mocks.calls.push(['closeWindow']),
}))
vi.mock('@/lib/oauth/codeStore', () => ({ dropCodesOf: () => mocks.calls.push(['dropCodes']) }))

const { POST } = await import('./route')

const post = (action: unknown, headers: Record<string, string> = {}) =>
  POST(
    new Request('https://qr.example/api/oauth/control', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
      body: JSON.stringify({ action }),
    }),
  )

const OLD_LOGIN = new Date(Date.now() - 60 * 60 * 1000)

beforeEach(() => {
  mocks.loggedInAt = new Date()
  mocks.sessionToken = 'valid'
  mocks.calls = []
  vi.stubEnv('MCP_ENABLED', '1')
  vi.stubEnv('APP_ENV', 'development')
  vi.stubEnv('QR_BASE_URL', 'https://qr.example')
})

describe('MCP の停止と読み取り専用の口', () => {
  test('緊急停止は受付と認可コードも捨てて記録する', async () => {
    mocks.loggedInAt = OLD_LOGIN

    const response = await post('stop')

    expect(response.status).toBe(200)
    expect(mocks.calls).toEqual([['stopped', 'tommie', true], ['closeWindow'], ['dropCodes'], ['log', 'stop']])
  })

  test.each(['resume', 'readonly_off'])('%s はログインし直して間もないときだけ', async (action) => {
    mocks.loggedInAt = OLD_LOGIN
    expect((await post(action)).status).toBe(403)
    expect(mocks.calls).toEqual([])

    mocks.loggedInAt = new Date()
    expect((await post(action)).status).toBe(200)
  })

  test('読み取り専用にするのは、いつでもできる', async () => {
    mocks.loggedInAt = OLD_LOGIN

    expect((await post('readonly_on')).status).toBe(200)
    expect(mocks.calls).toEqual([['readOnly', 'tommie', 'manual'], ['log', 'readonly_on']])
  })

  test('見た印は記録に残さない', async () => {
    expect((await post('seen')).status).toBe(200)
    expect(mocks.calls).toEqual([['seen', 'tommie']])
  })

  test('知らない操作は 400', async () => {
    expect((await post('drop')).status).toBe(400)
    expect(mocks.calls).toEqual([])
  })

  test('ログインしていなければ 401', async () => {
    mocks.sessionToken = null
    expect((await post('stop')).status).toBe(401)
    expect(mocks.calls).toEqual([])
  })

  test('よそのサイトからの呼び出しは 403', async () => {
    expect((await post('stop', { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect(mocks.calls).toEqual([])
  })

  test('MCP を開けていなければ 404', async () => {
    vi.stubEnv('MCP_ENABLED', '')
    expect((await post('stop')).status).toBe(404)
  })
})
