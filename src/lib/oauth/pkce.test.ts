import { createHash } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { isValidCodeChallenge, verifyCodeVerifier } from './pkce'

// RFC 7636 付録 B の例
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'

describe('pkce', () => {
  test('RFC 7636 の例の verifier は challenge に一致する', () => {
    expect(createHash('sha256').update(VERIFIER).digest('base64url')).toBe(CHALLENGE)
    expect(verifyCodeVerifier(VERIFIER, CHALLENGE)).toBe(true)
  })

  test('違う verifier は通さない', () => {
    expect(verifyCodeVerifier(`${VERIFIER}x`, CHALLENGE)).toBe(false)
    expect(verifyCodeVerifier('', CHALLENGE)).toBe(false)
  })

  test('challenge は base64url の 43 文字だけ', () => {
    expect(isValidCodeChallenge(CHALLENGE)).toBe(true)
    expect(isValidCodeChallenge(CHALLENGE.slice(1))).toBe(false)
    expect(isValidCodeChallenge(`${CHALLENGE.slice(1)}=`)).toBe(false)
  })
})
