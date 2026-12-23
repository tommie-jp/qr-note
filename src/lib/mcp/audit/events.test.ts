import { describe, expect, test } from 'vitest'
import { isAlertEvent, logFilterOf, MCP_EVENT_LABELS } from './events'

describe('出来事の種類', () => {
  test.each([
    ['writes', 'writes'],
    ['problems', 'problems'],
    ['all', 'all'],
    ['こわい値', 'all'],
    [undefined, 'all'],
  ])('絞り込み %s は %s', (value, expected) => {
    expect(logFilterOf(value)).toBe(expected)
  })

  test.each([
    ['consent_allow', 1],
    ['token_reuse', 1],
    ['write_limit', 1],
    ['bad_key', 20],
    ['auth_fail', 20],
  ] as const)('%s (%i 回) はメニューに印を出す', (kind, count) => {
    expect(isAlertEvent(kind, count)).toBe(true)
  })

  test.each([
    ['call', 100],
    ['connect', 1],
    ['auth_fail', 19],
    ['bad_key', 1],
  ] as const)('%s (%i 回) は印を出さない', (kind, count) => {
    expect(isAlertEvent(kind, count)).toBe(false)
  })

  test('どの種類にも画面の言葉がある', () => {
    for (const label of Object.values(MCP_EVENT_LABELS)) {
      expect(label.length).toBeGreaterThan(0)
    }
  })
})
