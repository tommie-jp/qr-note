import { describe, expect, test } from 'vitest'
import { decideRefresh, REFRESH_REUSE_GRACE_MS, type RefreshRow } from './refreshPolicy'

const NOW = new Date('2026-12-14T03:00:00Z')
const CLIENT = 'client-a'

function row(over: Partial<RefreshRow> = {}): RefreshRow {
  return {
    kind: 'refresh',
    clientId: CLIENT,
    expiresAt: new Date(NOW.getTime() + 60_000),
    usedAt: null,
    ...over,
  }
}

describe('decideRefresh', () => {
  test('未使用で期限内のリフレッシュトークンは入れ替える', () => {
    expect(decideRefresh(row(), CLIENT, NOW)).toBe('rotate')
  })

  test.each([
    ['行が無い', null],
    ['アクセストークンを出された', row({ kind: 'access' })],
    ['別のクライアントの物', row({ clientId: 'client-b' })],
    ['期限切れ', row({ expiresAt: NOW })],
  ])('%s なら断るだけ (束は失効させない)', (_label, value) => {
    expect(decideRefresh(value, CLIENT, NOW)).toBe('reject')
  })

  test('使い終わった物が猶予を過ぎて再び出されたら、束ごと失効させる', () => {
    const usedAt = new Date(NOW.getTime() - REFRESH_REUSE_GRACE_MS - 1)
    expect(decideRefresh(row({ usedAt }), CLIENT, NOW)).toBe('revoke')
  })

  test('使った直後の再送 (通信のやり直し) は断るだけで、束は残す', () => {
    const usedAt = new Date(NOW.getTime() - REFRESH_REUSE_GRACE_MS)
    expect(decideRefresh(row({ usedAt }), CLIENT, NOW)).toBe('reject')
  })

  test('期限切れでも、使い終わった物の再使用は失効を優先する', () => {
    const usedAt = new Date(NOW.getTime() - REFRESH_REUSE_GRACE_MS - 1)
    expect(decideRefresh(row({ usedAt, expiresAt: NOW }), CLIENT, NOW)).toBe('revoke')
  })

  test('別のクライアントが使い終わった物を出しても、束は失効させない', () => {
    const usedAt = new Date(NOW.getTime() - REFRESH_REUSE_GRACE_MS - 1)
    expect(decideRefresh(row({ usedAt, clientId: 'client-b' }), CLIENT, NOW)).toBe('reject')
  })
})
