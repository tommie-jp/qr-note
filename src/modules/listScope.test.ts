import { describe, expect, test } from 'vitest'
import { listHiddenQuery, listScopedQuery } from './listScope'

// 一覧の暗黙の絞り (docs/132)。書き換えの細部は lib/search/rewrite.test.ts
describe('listScopedQuery', () => {
  test('一覧は予定を除いた式で引く', () => {
    expect(listScopedQuery('')).toBe('!#予定')
    expect(listScopedQuery('抵抗')).toBe('!#予定 (抵抗)')
  })

  test('式が #予定 に触れていればそのまま', () => {
    expect(listScopedQuery('#予定 歯医者')).toBe('#予定 歯医者')
  })

  test('カレンダーの式 (#予定 を足した式) を通しても変わらない', () => {
    expect(listScopedQuery('#予定 (#仕事)')).toBe('#予定 (#仕事)')
  })
})

describe('listHiddenQuery', () => {
  test('外した分だけを見る式を返す', () => {
    expect(listHiddenQuery('')).toBe('#予定')
    expect(listHiddenQuery('抵抗')).toBe('#予定 (抵抗)')
  })

  test('外していなければ null', () => {
    expect(listHiddenQuery('#予定')).toBeNull()
    expect(listHiddenQuery('!#予定 抵抗')).toBeNull()
  })
})
