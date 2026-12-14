import { afterEach, describe, expect, test } from 'vitest'
import {
  clearCodesForTest,
  CODE_TTL_MS,
  consumeCode,
  dropCodesOf,
  issueCode,
  type CodeGrant,
} from './codeStore'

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

  test('利用者のコードをまとめて捨てると、その人の物だけ引き換えられなくなる', () => {
    const mine = issueCode(GRANT, 1000)
    const mine2 = issueCode(GRANT, 1000)
    const others = issueCode({ ...GRANT, userName: 'someone' }, 1000)

    expect(dropCodesOf('tommie')).toBe(2)

    expect(consumeCode(mine, 1001)).toBeNull()
    expect(consumeCode(mine2, 1001)).toBeNull()
    expect(consumeCode(others, 1001)).toEqual({ ...GRANT, userName: 'someone' })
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
