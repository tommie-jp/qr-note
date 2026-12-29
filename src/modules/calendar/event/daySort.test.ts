import { describe, expect, test } from 'vitest'
import { compareDayEventsBy, groupBreaks, groupRange, sortGroupOf, type DayOrder } from './daySort'
import type { DayEvent } from './monthLayout'
import type { EventPriority } from './parseEvent'

const MANUAL: DayOrder = { daySort: 'manual', tags: [] }
const PRIORITY: DayOrder = { daySort: 'priority', tags: [] }
const BY_TAG: DayOrder = { daySort: 'tag', tags: ['仕事', '私事'] }
const START = '2026-12-23T00:00:00+09:00'
const END = '2026-12-24T00:00:00+09:00'
const ev = (itemId: string, priority?: EventPriority, extra: Partial<DayEvent> = {}): DayEvent => ({
  itemId,
  title: itemId,
  start: START,
  end: END,
  allDay: true,
  priority,
  ...extra,
})
const ids = (events: readonly DayEvent[]) => events.map((e) => e.itemId)

describe('compareDayEventsBy (日の一覧の並び、docs/126 §1-44)', () => {
  test('手動は今までの並び (優先度では並べない)', () => {
    const events = [ev('a', 'low', { order: 1 }), ev('b', 'highest', { order: 2 })]
    expect(ids([...events].sort(compareDayEventsBy(MANUAL)))).toEqual(['a', 'b'])
  })

  test('優先度順は高い順、同じ優先度の中は手動の順', () => {
    const events = [
      ev('low1', 'low', { order: 1 }),
      ev('norm', undefined, { order: 2 }),
      ev('top', 'highest', { order: 3 }),
      ev('high2', 'high', { order: 5 }),
      ev('high1', 'high', { order: 4 }),
      ev('bottom', 'lowest'),
    ]
    expect(ids([...events].sort(compareDayEventsBy(PRIORITY)))).toEqual(['top', 'high1', 'high2', 'norm', 'low1', 'bottom'])
  })

  test('キャンセルした予定も済みと同じく最後 (手動・優先度順とも)', () => {
    const events = [ev('off', 'highest', { cancelled: true, order: 1 }), ev('low', 'low', { order: 2 })]
    expect(ids([...events].sort(compareDayEventsBy(MANUAL)))).toEqual(['low', 'off'])
    expect(ids([...events].sort(compareDayEventsBy(PRIORITY)))).toEqual(['low', 'off'])
    expect(sortGroupOf(PRIORITY, events[0])).toBe(sortGroupOf(PRIORITY, ev('done', 'low', { done: true })))
  })

  test('優先度順でも済みは最後 (済みの中は優先度で分けない)', () => {
    const events = [ev('doneTop', 'highest', { done: true, order: 1 }), ev('low', 'low', { order: 2 }), ev('doneLow', 'low', { done: true, order: 3 })]
    expect(ids([...events].sort(compareDayEventsBy(PRIORITY)))).toEqual(['low', 'doneTop', 'doneLow'])
  })
})

describe('groupBreaks (区切りの線)', () => {
  test('優先度の変わる行の上に線。済みの前には引かない', () => {
    const rows = [ev('a', 'highest'), ev('b', 'high'), ev('c', 'high'), ev('d'), ev('e', 'low', { done: true })]
    expect([...groupBreaks(PRIORITY, rows).keys()]).toEqual(['b', 'd'])
  })

  test('1 つの優先度だけなら線は無い', () => {
    expect(groupBreaks(PRIORITY, [ev('a'), ev('b')]).size).toBe(0)
  })
})

describe('sortGroupOf / groupRange (ドラッグの組)', () => {
  test('手動は 1 つの組、優先度順は優先度ごと・済みは済みの組', () => {
    expect(sortGroupOf(MANUAL, ev('a', 'high'))).toBe(sortGroupOf(MANUAL, ev('b', 'low')))
    expect(sortGroupOf(PRIORITY, ev('a', 'high'))).not.toBe(sortGroupOf(PRIORITY, ev('b', 'low')))
    expect(sortGroupOf(PRIORITY, ev('a', 'high', { done: true }))).toBe(sortGroupOf(PRIORITY, ev('b', 'low', { done: true })))
  })

  test('組の端の位置 (始まりと終わり、両端を含む)', () => {
    const rows = [ev('a', 'highest'), ev('b', 'high'), ev('c', 'high'), ev('d')]
    expect(groupRange(PRIORITY, rows, 'c')).toEqual({ first: 1, last: 2 })
    expect(groupRange(MANUAL, rows, 'c')).toEqual({ first: 0, last: 3 })
  })
})

describe('タグ順 (docs/126 §1-46)', () => {
  const work = ev('work', 'low', { tags: ['仕事'] })
  const workHigh = ev('workHigh', 'high', { tags: ['私事', '仕事'] })
  const home = ev('home', 'highest', { tags: ['私事'] })
  const other = ev('other', 'highest', { tags: ['メモ'] })
  const old = ev('old')
  const done = ev('done', 'highest', { tags: ['仕事'], done: true })
  const sorted = [done, old, other, home, work, workHigh].sort(compareDayEventsBy(BY_TAG))

  test('一覧の順 → 優先度の順。複数のタグは上のタグ、無ければ「その他」で最後、済みはさらに後', () => {
    expect(ids(sorted)).toEqual(['workHigh', 'work', 'home', 'other', 'old', 'done'])
  })

  test('組の先頭の行に名前。組が 1 つなら出さない', () => {
    expect([...groupBreaks(BY_TAG, sorted)]).toEqual([
      ['workHigh', '仕事'],
      ['home', '私事'],
      ['other', 'その他'],
    ])
    expect(groupBreaks(BY_TAG, [workHigh, work, done]).size).toBe(0)
  })

  test('動かせるのは同じタグの同じ優先度の中だけ', () => {
    expect(groupRange(BY_TAG, sorted, 'work')).toEqual({ first: 1, last: 1 })
  })
})
