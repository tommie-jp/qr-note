import { describe, expect, test } from 'vitest'
import { relativeDayLabel } from './relativeDay'

describe('relativeDayLabel (日の一覧の見出しの「(今日)」など)', () => {
  test('今日・昨日・明日', () => {
    expect(relativeDayLabel('2026-12-08', '2026-12-08')).toBe('(今日)')
    expect(relativeDayLabel('2026-12-07', '2026-12-08')).toBe('(昨日)')
    expect(relativeDayLabel('2026-12-09', '2026-12-08')).toBe('(明日)')
  })

  test('2 日以上離れていれば日数', () => {
    expect(relativeDayLabel('2026-12-06', '2026-12-08')).toBe('(2日前)')
    expect(relativeDayLabel('2026-12-20', '2026-12-08')).toBe('(12日後)')
  })

  test('月・年をまたいでも暦の日数で数える', () => {
    expect(relativeDayLabel('2027-01-01', '2026-12-31')).toBe('(明日)')
    expect(relativeDayLabel('2026-11-30', '2026-12-08')).toBe('(8日前)')
  })
})
