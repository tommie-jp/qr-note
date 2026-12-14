import { describe, expect, test } from 'vitest'
import {
  CONNECT_WINDOW_MS,
  connectWindowValue,
  isRegisteredInWindow,
  readConnectWindow,
} from './connectWindow'

const NOW = new Date('2026-12-14T03:00:00Z')

describe('connectWindowValue', () => {
  test('いまから 10 分後の時刻を ISO で返す', () => {
    expect(connectWindowValue(NOW)).toBe('2026-12-14T03:10:00.000Z')
    expect(CONNECT_WINDOW_MS).toBe(10 * 60 * 1000)
  })
})

describe('readConnectWindow', () => {
  test('期限の前なら、閉じる時刻を返す', () => {
    const until = readConnectWindow('2026-12-14T03:10:00.000Z', NOW)
    expect(until?.toISOString()).toBe('2026-12-14T03:10:00.000Z')
  })

  test.each([
    ['設定が無い', null],
    ['閉じた (空)', ''],
    ['日時として読めない', 'open'],
    ['ちょうど期限', '2026-12-14T03:00:00.000Z'],
    ['期限を過ぎた', '2026-12-14T02:59:59.000Z'],
    // 受付は 10 分。それより先の値は開けたままにする書き換えなので、閉じた扱いに倒す
    ['10 分より先', '2026-12-14T03:10:00.001Z'],
  ])('%s なら閉じている (null)', (_label, value) => {
    expect(readConnectWindow(value, NOW)).toBeNull()
  })
})

describe('isRegisteredInWindow', () => {
  // 03:00 に開いた受付 (03:10 に閉じる)
  const until = new Date('2026-12-14T03:10:00.000Z')

  test('受付を開いた後に届いた登録は通す', () => {
    expect(isRegisteredInWindow(new Date('2026-12-14T03:00:00.000Z'), until)).toBe(true)
    expect(isRegisteredInWindow(new Date('2026-12-14T03:04:00.000Z'), until)).toBe(true)
  })

  test('受付を開く前に届いた登録は通さない (前の受付の間に仕込まれた物)', () => {
    expect(isRegisteredInWindow(new Date('2026-12-14T02:59:59.999Z'), until)).toBe(false)
    expect(isRegisteredInWindow(new Date('2026-12-13T03:04:00.000Z'), until)).toBe(false)
  })
})
