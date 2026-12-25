import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MAX_TEXT_LENGTH } from '@/lib/validation'
import {
  failEnvelope,
  jsonContract,
  okEnvelope,
  responseContract,
} from '@/test/routeResponse'

// 編集画面のライブプレビューが回路図を描かせる口 (docs/70-編集ライブプレビュー計画.md §7)。
// 描画 (circuit/yaml.ts) は差し替え、門番・本文の検算・結果の包み方を見る。
// 描画そのものは lib 側のテストが受け持つ
const mocks = vi.hoisted(() => ({
  sessionToken: null as string | null,
  validToken: 'valid-session-token',
  renderYaml: vi.fn(),
}))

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
    token === mocks.validToken
      ? { userName: 'tommie', expiresAt: new Date('2099-01-01T00:00:00.000Z'), createdAt: new Date() }
      : null,
}))

vi.mock('@/lib/circuit/yaml', () => ({
  renderCircuitYaml: (source: string) => mocks.renderYaml(source),
}))

const { POST } = await import('./route')

function circuitRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/circuits', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

const NO_SOURCE = failEnvelope('回路図のソースがありません')

beforeEach(() => {
  mocks.sessionToken = mocks.validToken
  mocks.renderYaml.mockReset().mockResolvedValue({ svg: '<svg>yaml</svg>', notices: [] })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('拒否系 (描く前に弾く)', () => {
  test('未ログインはクロスサイト判定より先に 401', async () => {
    mocks.sessionToken = null

    const res = await POST(circuitRequest({ source: 'x' }, { 'sec-fetch-site': 'cross-site' }))

    expect(await responseContract(res)).toEqual(
      jsonContract(401, failEnvelope('ログインが必要です')),
    )
    expect(mocks.renderYaml).not.toHaveBeenCalled()
  })

  test('クロスサイトは 403', async () => {
    const res = await POST(circuitRequest({ source: 'x' }, { 'sec-fetch-site': 'cross-site' }))

    expect(await responseContract(res)).toEqual(
      jsonContract(403, failEnvelope('クロスサイトからの呼び出しは許可されていません')),
    )
    expect(mocks.renderYaml).not.toHaveBeenCalled()
  })

  test('JSON にならない本文は 400 (ソースが無い扱い)', async () => {
    const res = await POST(circuitRequest('{'))

    expect(await responseContract(res)).toEqual(jsonContract(400, NO_SOURCE))
  })

  test('空白だけのソースは 400', async () => {
    const res = await POST(circuitRequest({ source: '  \n ' }))

    expect(await responseContract(res)).toEqual(jsonContract(400, NO_SOURCE))
  })

  test('文字列でないソースは 400', async () => {
    const res = await POST(circuitRequest({ source: 42 }))

    expect(await responseContract(res)).toEqual(jsonContract(400, NO_SOURCE))
  })

  test('本文の上限より長いソースは 413', async () => {
    const res = await POST(circuitRequest({ source: 'a'.repeat(MAX_TEXT_LENGTH + 1) }))

    expect(await responseContract(res)).toEqual(
      jsonContract(413, failEnvelope('回路図のソースが長すぎます')),
    )
  })

  // circuitikz は 2026-12 に描画を削除した。開いたままの古い画面が送ってくる
  test.each(['mermaid', 'circuitikz', undefined])('描かないフェンス言語 (%s) は 400', async (lang) => {
    const res = await POST(circuitRequest({ source: 'x', lang }))

    expect(await responseContract(res)).toEqual(
      jsonContract(400, failEnvelope('知らないフェンス言語です')),
    )
    expect(mocks.renderYaml).not.toHaveBeenCalled()
  })
})

describe('描画', () => {
  // 回路図は本文の一部で、閲覧ではデモでも描かれている
  test('デモでも断らない', async () => {
    vi.stubEnv('DEMO_MODE', '1')

    const res = await POST(circuitRequest({ source: 'x', lang: 'circuit' }))

    expect(res.status).toBe(200)
  })

  test('trim したソースで描き、結果をそのまま包んで返す', async () => {
    const res = await POST(
      circuitRequest({ source: ' parts: []\n', lang: 'circuit' }, { 'sec-fetch-site': 'same-origin' }),
    )

    expect(await responseContract(res)).toEqual(
      jsonContract(200, okEnvelope({ svg: '<svg>yaml</svg>', notices: [] })),
    )
    expect(mocks.renderYaml).toHaveBeenCalledWith('parts: []')
  })

  // 書き間違いは普通のことなので 5xx にしない
  test('描けなかった理由は 200 で返す', async () => {
    mocks.renderYaml.mockResolvedValue({ error: '1 行目: 読めません', notices: [] })

    const res = await POST(circuitRequest({ source: 'x', lang: 'circuit' }))

    expect(await responseContract(res)).toEqual(
      jsonContract(200, okEnvelope({ error: '1 行目: 読めません', notices: [] })),
    )
  })
})
