import { describe, expect, test } from 'vitest'
import { compareDayEventsBy, groupRange, priorityBreaks, sortGroupOf } from './daySort'
import type { DayEvent } from './monthLayout'
import type { EventPriority } from './parseEvent'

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
    expect(ids([...events].sort(compareDayEventsBy('manual')))).toEqual(['a', 'b'])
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
    expect(ids([...events].sort(compareDayEventsBy('priority')))).toEqual(['top', 'high1', 'high2', 'norm', 'low1', 'bottom'])
  })

  test('優先度順でも済みは最後 (済みの中は優先度で分けない)', () => {
    const events = [ev('doneTop', 'highest', { done: true, order: 1 }), ev('low', 'low', { order: 2 }), ev('doneLow', 'low', { done: true, order: 3 })]
    expect(ids([...events].sort(compareDayEventsBy('priority')))).toEqual(['low', 'doneTop', 'doneLow'])
  })
})

describe('priorityBreaks (区切りの線)', () => {
  test('優先度の変わる行の上に線。済みの前には引かない', () => {
    const rows = [ev('a', 'highest'), ev('b', 'high'), ev('c', 'high'), ev('d'), ev('e', 'low', { done: true })]
    expect([...priorityBreaks(rows)]).toEqual(['b', 'd'])
  })

  test('1 つの優先度だけなら線は無い', () => {
    expect(priorityBreaks([ev('a'), ev('b')]).size).toBe(0)
  })
})

describe('sortGroupOf / groupRange (ドラッグの組)', () => {
  test('手動は 1 つの組、優先度順は優先度ごと・済みは済みの組', () => {
    expect(sortGroupOf('manual', ev('a', 'high'))).toBe(sortGroupOf('manual', ev('b', 'low')))
    expect(sortGroupOf('priority', ev('a', 'high'))).not.toBe(sortGroupOf('priority', ev('b', 'low')))
    expect(sortGroupOf('priority', ev('a', 'high', { done: true }))).toBe(sortGroupOf('priority', ev('b', 'low', { done: true })))
  })

  test('組の端の位置 (始まりと終わり、両端を含む)', () => {
    const rows = [ev('a', 'highest'), ev('b', 'high'), ev('c', 'high'), ev('d')]
    expect(groupRange('priority', rows, 'c')).toEqual({ first: 1, last: 2 })
    expect(groupRange('manual', rows, 'c')).toEqual({ first: 0, last: 3 })
  })
})
