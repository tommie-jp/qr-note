import { afterEach, describe, expect, test } from 'vitest'
import { clearCodesForTest, CODE_TTL_MS, consumeCode, issueCode, type CodeGrant } from './codeStore'

const GRANT: CodeGrant = {
  clientId: 'client',
  redirectUri: 'https://claude.ai/api/mcp/auth_callback',
  codeChallenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  userName: 'tommie',
  scope: 'calendar',
}

afterEach(() => clearCodesForTest())

describe('codeStore', () => {
  test('発行したコードは 1 回だけ引き換えられる', () => {
    const code = issueCode(GRANT, 1000)
    expect(consumeCode(code, 1001)).toEqual(GRANT)
    expect(consumeCode(code, 1002)).toBeNull()
  })

  test('期限を過ぎたコードは引き換えられない', () => {
    const code = issueCode(GRANT, 1000)
    expect(consumeCode(code, 1000 + CODE_TTL_MS)).toBeNull()
  })

  test('知らないコードは null', () => {
    expect(consumeCode('nope', 1000)).toBeNull()
  })

  test('上限を超えると古いコードから捨てる', () => {
    const first = issueCode(GRANT, 1000)
    for (let i = 0; i < 100; i++) {
      issueCode(GRANT, 1000)
    }
    expect(consumeCode(first, 1001)).toBeNull()
  })
})
