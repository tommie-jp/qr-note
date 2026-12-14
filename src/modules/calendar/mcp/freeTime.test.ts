import { describe, expect, test } from 'vitest'
import { jstDate } from '../event/eventTime'
import { findFreeSlots, type BusySpan, type FreeTimeQuery } from './freeTime'

function span(date: string, start: string, end: string): BusySpan {
  return { start: jstDate(date, start), end: jstDate(date, end) }
}

const BASE: FreeTimeQuery = {
  from: '2026-12-15',
  to: '2026-12-15',
  dayStartMinutes: 9 * 60,
  dayEndMinutes: 18 * 60,
  durationMinutes: 60,
  now: jstDate('2026-12-14', '12:00'),
}

describe('findFreeSlots', () => {
  test('予定の無い日はまるごと空き', () => {
    expect(findFreeSlots([], BASE)).toEqual([{ date: '2026-12-15', start: '09:00', end: '18:00', minutes: 540 }])
  })

  test('予定の前後を空きにする。重なる予定はまとめる', () => {
    const busy = [span('2026-12-15', '10:00', '11:00'), span('2026-12-15', '10:30', '12:00'), span('2026-12-15', '15:00', '16:00')]
    expect(findFreeSlots(busy, BASE)).toEqual([
      { date: '2026-12-15', start: '09:00', end: '10:00', minutes: 60 },
      { date: '2026-12-15', start: '12:00', end: '15:00', minutes: 180 },
      { date: '2026-12-15', start: '16:00', end: '18:00', minutes: 120 },
    ])
  })

  test('要る長さに足りない隙間は出さない', () => {
    const busy = [span('2026-12-15', '09:30', '17:30')]
    expect(findFreeSlots(busy, BASE)).toEqual([])
  })

  test('範囲の外の予定は関係しない', () => {
    const busy = [span('2026-12-15', '07:00', '08:00'), span('2026-12-15', '19:00', '20:00')]
    expect(findFreeSlots(busy, BASE)).toHaveLength(1)
  })

  test('前の日から続く予定は朝を塞ぐ', () => {
    const busy = [{ start: jstDate('2026-12-14', '22:00'), end: jstDate('2026-12-15', '10:00') }]
    expect(findFreeSlots(busy, BASE)[0]).toMatchObject({ start: '10:00', end: '18:00' })
  })

  test('今日は今より前を探さない (5 分刻みに切り上げる)', () => {
    const query = { ...BASE, from: '2026-12-14', to: '2026-12-14', now: jstDate('2026-12-14', '13:02') }
    expect(findFreeSlots([], query)).toEqual([{ date: '2026-12-14', start: '13:05', end: '18:00', minutes: 295 }])
  })

  test('日をまたいで探す。24:00 まで探せる', () => {
    const query = { ...BASE, to: '2026-12-16', dayStartMinutes: 22 * 60, dayEndMinutes: 24 * 60 }
    expect(findFreeSlots([], query)).toEqual([
      { date: '2026-12-15', start: '22:00', end: '24:00', minutes: 120 },
      { date: '2026-12-16', start: '22:00', end: '24:00', minutes: 120 },
    ])
  })
})
