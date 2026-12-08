import { describe, expect, test } from 'vitest'
import {
  DEFAULT_LAYOUT_FIELDS,
  parseLayoutFieldsStrict,
  readListDisplay,
  rowDateKey,
  rowLayoutOf,
  sameListDisplay,
  serializeLayoutFields,
  shownRowFields,
  toggleRowField,
} from './listDisplay'

const NONE = { img: false, date: false, tags: false, body: false }

describe('fields cookie の読み書き', () => {
  test('既定はリストが画像だけ、グリッドが画像・タグ・本文', () => {
    expect(serializeLayoutFields(DEFAULT_LAYOUT_FIELDS)).toBe('list:img|grid:img.tags.body')
  })

  test('書いた値を読み戻すと同じ組になる', () => {
    const fields = {
      list: { img: false, date: true, tags: true, body: false },
      grid: NONE,
    }

    expect(parseLayoutFieldsStrict(serializeLayoutFields(fields))).toEqual(fields)
  })

  test('項目が空のレイアウトも読める', () => {
    expect(parseLayoutFieldsStrict('list:|grid:')).toEqual({ list: NONE, grid: NONE })
  })

  test.each([
    ['知らない項目', 'list:img.foo|grid:'],
    ['レイアウトが足りない', 'list:img'],
    ['同じレイアウトが 2 度', 'list:img|list:tags'],
    ['知らないレイアウト', 'list:img|image:img'],
    ['区切りが多い', 'list:img:tags|grid:'],
    ['文字列でない', 42],
    ['空', ''],
  ])('%s は断る', (_label, value) => {
    expect(parseLayoutFieldsStrict(value)).toBeNull()
  })
})

describe('readListDisplay (cookie 2 つから表示の組)', () => {
  test('cookie が無ければリストの既定', () => {
    expect(readListDisplay(undefined, undefined)).toEqual({
      view: 'list',
      fields: DEFAULT_LAYOUT_FIELDS,
    })
  })

  test('fields があればそれを使う', () => {
    expect(readListDisplay('grid', 'list:tags|grid:date')).toEqual({
      view: 'grid',
      fields: {
        list: { ...NONE, tags: true },
        grid: { ...NONE, date: true },
      },
    })
  })

  // docs/134 §2 の読み替え表
  test('旧い 小 はリスト + 画像', () => {
    const display = readListDisplay('compact', undefined)

    expect(display.view).toBe('list')
    expect(shownRowFields(display)).toEqual({ ...NONE, img: true })
  })

  test('旧い 中 はリスト + 画像・タグ', () => {
    const display = readListDisplay('medium', undefined)

    expect(display.view).toBe('list')
    expect(shownRowFields(display)).toEqual({ ...NONE, img: true, tags: true })
    expect(display.fields.grid).toEqual(DEFAULT_LAYOUT_FIELDS.grid)
  })

  test('旧い 大 はグリッド + 画像・タグ・本文', () => {
    const display = readListDisplay('card', undefined)

    expect(display.view).toBe('grid')
    expect(shownRowFields(display)).toEqual({ img: true, date: false, tags: true, body: true })
  })

  test('壊れた fields は旧い view からの読み替えに戻る', () => {
    expect(shownRowFields(readListDisplay('medium', 'garbage')).tags).toBe(true)
  })

  test('fields があれば旧い 中 でもそちらを優先する', () => {
    expect(shownRowFields(readListDisplay('medium', 'list:|grid:')).tags).toBe(false)
  })
})

describe('レイアウトと項目', () => {
  test('画像表示で行を描くとき (選択モードなど) はリストの項目を使う', () => {
    const display = {
      view: 'image' as const,
      fields: { list: { ...NONE, tags: true }, grid: NONE },
    }

    expect(rowLayoutOf('image')).toBe('list')
    expect(shownRowFields(display)).toEqual({ ...NONE, tags: true })
  })

  test('入れ切りは片方のレイアウトだけを変え、元の組は変えない', () => {
    const before = DEFAULT_LAYOUT_FIELDS

    const after = toggleRowField(before, 'list', 'date')

    expect(after.list.date).toBe(true)
    expect(after.grid).toBe(before.grid)
    expect(before.list.date).toBe(false)
  })

  test('組の比較は中身で見る', () => {
    const a = { view: 'list' as const, fields: DEFAULT_LAYOUT_FIELDS }
    const b = { view: 'list' as const, fields: toggleRowField(toggleRowField(DEFAULT_LAYOUT_FIELDS, 'list', 'tags'), 'list', 'tags') }

    expect(sameListDisplay(a, b)).toBe(true)
    expect(sameListDisplay(a, { ...a, view: 'grid' })).toBe(false)
    expect(sameListDisplay(a, { ...a, fields: toggleRowField(a.fields, 'grid', 'img') })).toBe(false)
  })
})

describe('rowDateKey (日付に出す列)', () => {
  test.each([
    ['registered', 'createdAt'],
    ['registeredDesc', 'createdAt'],
    ['updated', 'updatedAt'],
    ['accessed', 'updatedAt'],
    ['title', 'updatedAt'],
  ] as const)('%s は %s', (sort, key) => {
    expect(rowDateKey(sort)).toBe(key)
  })
})
