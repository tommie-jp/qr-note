import { describe, expect, test } from 'vitest'
import { CLAUDE_REDIRECT_URI, isAllowedRedirectUri, matchesRegisteredRedirectUri } from './redirectUri'

describe('isAllowedRedirectUri', () => {
  test.each([
    [CLAUDE_REDIRECT_URI],
    ['http://localhost:51234/callback'],
    ['http://127.0.0.1:8080/callback'],
    ['http://[::1]:8080/callback'],
  ])('%s は登録できる', (uri) => {
    expect(isAllowedRedirectUri(uri)).toBe(true)
  })

  test.each([
    ['https://claude.ai/api/mcp/auth_callback/'],
    ['https://evil.example/api/mcp/auth_callback'],
    ['https://localhost:51234/callback'],
    ['http://localhost:51234/other'],
    ['http://user:pass@localhost:51234/callback'],
    ['http://localhost:51234/callback#x'],
    ['http://localhost.evil.example/callback'],
    ['javascript:alert(1)'],
    ['not a url'],
  ])('%s は断る', (uri) => {
    expect(isAllowedRedirectUri(uri)).toBe(false)
  })

  test('環境変数で足した届け先は完全一致で通す', () => {
    const extra = ['https://claude.com/api/mcp/auth_callback']
    expect(isAllowedRedirectUri('https://claude.com/api/mcp/auth_callback', extra)).toBe(true)
    expect(isAllowedRedirectUri('https://claude.com/api/mcp/auth_callback?x=1', extra)).toBe(false)
  })
})

describe('matchesRegisteredRedirectUri', () => {
  test('登録した値と完全一致なら通す', () => {
    expect(matchesRegisteredRedirectUri([CLAUDE_REDIRECT_URI], CLAUDE_REDIRECT_URI)).toBe(true)
  })

  test('ループバックはポートだけ違っても通す', () => {
    expect(
      matchesRegisteredRedirectUri(['http://localhost:1111/callback'], 'http://localhost:2222/callback'),
    ).toBe(true)
  })

  test('ループバックでもホストが違えば断る', () => {
    expect(
      matchesRegisteredRedirectUri(['http://localhost:1111/callback'], 'http://127.0.0.1:2222/callback'),
    ).toBe(false)
  })

  test('登録に無い届け先は断る', () => {
    expect(matchesRegisteredRedirectUri([CLAUDE_REDIRECT_URI], 'http://localhost:1/callback')).toBe(false)
  })
})
