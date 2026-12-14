// PKCE (RFC 7636) の検算。S256 だけを受ける (plain は受けない。Claude は毎回 S256)
import { createHash, timingSafeEqual } from 'node:crypto'

// code_challenge は SHA-256 (32 バイト) の base64url なので、パディング無しで 43 字
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/
// code_verifier は unreserved の 43〜128 字 (RFC 7636 §4.1)
const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/

export function isValidCodeChallenge(value: string): boolean {
  return CHALLENGE.test(value)
}

export function verifyCodeVerifier(verifier: string, challenge: string): boolean {
  if (!VERIFIER.test(verifier) || !isValidCodeChallenge(challenge)) {
    return false
  }
  const digest = Buffer.from(createHash('sha256').update(verifier, 'ascii').digest('base64url'))
  const expected = Buffer.from(challenge)
  return digest.length === expected.length && timingSafeEqual(digest, expected)
}
