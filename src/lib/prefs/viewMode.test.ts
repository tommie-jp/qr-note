import { expect, test } from 'vitest'
import {
  DEFAULT_VIEW_MODE,
  fetchViewOf,
  parseViewMode,
  VIEW_MODES,
} from './viewMode'

test.each(['list', 'grid', 'image'] as const)('%s を受け付ける', (mode) => {
  expect(parseViewMode(mode)).toBe(mode)
})

// 並びがそのまま下部バーの循環になる
test('循環の順は リスト → グリッド → 画像', () => {
  expect(VIEW_MODES).toEqual(['list', 'grid', 'image'])
})

test('既定はリスト (今までの既定の 小 と同じ見た目)', () => {
  expect(DEFAULT_VIEW_MODE).toBe('list')
  expect(parseViewMode(undefined)).toBe('list')
})

// cookie に旧い値が残っている端末 (docs/134 §2)
test.each([
  ['compact', 'list'],
  ['medium', 'list'],
  ['card', 'grid'],
] as const)('旧い値 %s は %s に読み替える', (legacy, mode) => {
  expect(parseViewMode(legacy)).toBe(mode)
})

test('知らない値は既定へ畳む', () => {
  // cookie は利用者が自由に書き換えられる外部入力
  expect(parseViewMode('huge')).toBe('list')
  expect(parseViewMode('')).toBe('list')
  expect(parseViewMode(null)).toBe('list')
  expect(parseViewMode(42)).toBe('list')
  expect(parseViewMode('toString')).toBe('list')
  expect(parseViewMode({ toString: () => 'grid' })).toBe('list')
})

test('サーバから引くときはリストとグリッドを同じ値に畳む', () => {
  expect(fetchViewOf('list')).toBe('list')
  expect(fetchViewOf('grid')).toBe('list')
  expect(fetchViewOf('image')).toBe('image')
})
