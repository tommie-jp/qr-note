import { describe, expect, test } from 'vitest'
import {
  activeCalendarTag,
  calendarTagQuery,
  isCalendarTagList,
  isCalendarTagTooLong,
  MAX_CALENDAR_TAG_LENGTH,
  MAX_CALENDAR_TAGS,
  normalizeCalendarTag,
  readCalendarTags,
} from './calendarTags'

describe('normalizeCalendarTag (入力をタグ名に)', () => {
  test('先頭の # は有っても無くてもよく、検索と同じく正規化する', () => {
    expect(normalizeCalendarTag('仕事')).toBe('仕事')
    expect(normalizeCalendarTag(' #Work ')).toBe('work')
    expect(normalizeCalendarTag('ＭＥＭＯ')).toBe('memo')
  })

  test('空・空白入り・#予定 は null', () => {
    expect(normalizeCalendarTag('')).toBeNull()
    expect(normalizeCalendarTag('#')).toBeNull()
    expect(normalizeCalendarTag('仕事 私事')).toBeNull()
    expect(normalizeCalendarTag('#予定')).toBeNull()
  })
})

describe('isCalendarTagList / readCalendarTags (保存値)', () => {
  test('正規化済み・重なりなし・上限までだけ通す', () => {
    expect(isCalendarTagList(['仕事', '私事'])).toBe(true)
    expect(isCalendarTagList([])).toBe(true)
    expect(isCalendarTagList(['Work'])).toBe(false)
    expect(isCalendarTagList(['仕事', '仕事'])).toBe(false)
    expect(isCalendarTagList(Array.from({ length: MAX_CALENDAR_TAGS + 1 }, (_, i) => `t${i}`))).toBe(false)
    expect(isCalendarTagList('仕事')).toBe(false)
  })

  test('読めるタグだけを拾い、重なりを除いて上限まで', () => {
    expect(readCalendarTags(['Work', 'work', 3, '予定', '私事'])).toEqual(['work', '私事'])
    expect(readCalendarTags(null)).toEqual([])
    expect(readCalendarTags(Array.from({ length: 10 }, (_, i) => `t${i}`))).toHaveLength(MAX_CALENDAR_TAGS)
  })
})

describe('タグの長さ', () => {
  test('上限ちょうどはよく、1 文字超えると長すぎる (サロゲートペアは 1 文字)', () => {
    expect(isCalendarTagTooLong('あ'.repeat(MAX_CALENDAR_TAG_LENGTH))).toBe(false)
    expect(isCalendarTagTooLong('あ'.repeat(MAX_CALENDAR_TAG_LENGTH + 1))).toBe(true)
    expect(isCalendarTagTooLong('𠮷'.repeat(MAX_CALENDAR_TAG_LENGTH))).toBe(false)
  })

  test('前に足した長いタグは読み込みで消さない', () => {
    const long = 'a'.repeat(MAX_CALENDAR_TAG_LENGTH + 1)
    expect(readCalendarTags([long])).toEqual([long])
  })
})

describe('activeCalendarTag (押されている釦)', () => {
  const tags = ['仕事', '私事']
  test('空の式は「すべて」、#タグ ちょうどはその釦', () => {
    expect(activeCalendarTag('  ', tags)).toEqual({ kind: 'all' })
    expect(activeCalendarTag('#仕事', tags)).toEqual({ kind: 'tag', tag: '仕事' })
  })

  test('一覧に無いタグ・他の式はどれも押されていない', () => {
    expect(activeCalendarTag('#メモ', tags)).toBeNull()
    expect(activeCalendarTag('#仕事 歯医者', tags)).toBeNull()
  })

  test('釦の式', () => {
    expect(calendarTagQuery(null)).toBe('')
    expect(calendarTagQuery('仕事')).toBe('#仕事')
  })
})
