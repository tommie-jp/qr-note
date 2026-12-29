import { describe, expect, test } from 'vitest'
import { dayProgress } from './dayProgress'

const ev = (done?: boolean) => ({ done })
const TODAY = '2026-12-23'

describe('dayProgress (日付の右の ✓ / 残n、docs/126 §1-21・§1-43)', () => {
  test('予定が無い日は、今日までなら done (✓ を出す)', () => {
    expect(dayProgress([], '2026-12-22', TODAY)).toEqual({ kind: 'done' })
    expect(dayProgress([], TODAY, TODAY)).toEqual({ kind: 'done' })
  })

  test('予定が無い未来の日は何も出さない', () => {
    expect(dayProgress([], '2026-12-24', TODAY)).toBeNull()
  })

  test('すべて済みなら done', () => {
    expect(dayProgress([ev(true), ev(true)], TODAY, TODAY)).toEqual({ kind: 'done' })
  })

  test('キャンセルした予定は残りに数えない', () => {
    expect(dayProgress([{ cancelled: true }, ev(false)], TODAY, TODAY)).toEqual({ kind: 'left', count: 1 })
    expect(dayProgress([{ cancelled: true }, ev(true)], TODAY, TODAY)).toEqual({ kind: 'done' })
  })

  test('済みでない予定があれば、その数を残す (done 無しの古い応答は未済)', () => {
    expect(dayProgress([ev(true), ev(false), ev()], TODAY, TODAY)).toEqual({ kind: 'left', count: 2 })
  })
})
