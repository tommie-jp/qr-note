import { describe, expect, test } from 'vitest'
import { isMcpKeyPath, isMcpKeyMetadataPath, mcpKeyPath } from './paths'
import { newMcpUrlKey, onlyTokensOf } from './urlKey'

describe('MCP の URL の鍵', () => {
  test('64 桁の 16 進の乱数', () => {
    const [first, second] = [newMcpUrlKey(), newMcpUrlKey()]
    expect(first).toMatch(/^[0-9a-f]{64}$/)
    expect(first).not.toBe(second)
  })

  test('鍵を付けたパスだけを MCP の口と見る', () => {
    const key = newMcpUrlKey()
    expect(isMcpKeyPath(mcpKeyPath(key))).toBe(true)
    expect(isMcpKeyMetadataPath(`/.well-known/oauth-protected-resource/api/mcp/${key}`)).toBe(true)
  })

  test.each(['/api/mcp', '/api/mcp/', `/api/mcp/${'A'.repeat(64)}`, `/api/mcp/${'a'.repeat(63)}`, `/x/api/mcp/${'a'.repeat(64)}`])(
    '%s は違う',
    (path) => {
      expect(isMcpKeyPath(path)).toBe(false)
    },
  )
})

describe('鍵の持ち主のトークンだけを通す', () => {
  const find = async (token: string) => (token === 'none' ? null : { userName: token })

  test('持ち主が同じなら通す', async () => {
    expect(await onlyTokensOf('tommie', find)('tommie')).toEqual({ userName: 'tommie' })
  })

  test.each([
    ['別の利用者のトークン', 'tommie', 'other'],
    ['知らないトークン', 'tommie', 'none'],
    ['鍵の持ち主がいない', null, 'tommie'],
  ])('%s は通さない', async (_case, keyOwner, token) => {
    expect(await onlyTokensOf(keyOwner, find)(token)).toBeNull()
  })
})
