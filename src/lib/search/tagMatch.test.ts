import { describe, expect, test } from 'vitest'
import { filterTagCounts, rankTagMatches, tagNeedle } from './tagMatch'

const self = (s: string) => s

describe('rankTagMatches', () => {
  test('前方一致を先に、途中の一致をその後ろに並べる (それぞれ入力の順)', () => {
    // Arrange
    const tags = ['可変抵抗', '抵抗', 'cap', '抵抗器', '合成抵抗']

    // Act
    const ranked = rankTagMatches('抵抗', tags, self)

    // Assert
    expect(ranked).toEqual(['抵抗', '抵抗器', '可変抵抗', '合成抵抗'])
  })

  test('空の語は全件を入力の順のまま返す', () => {
    expect(rankTagMatches('', ['b', 'a'], self)).toEqual(['b', 'a'])
  })

  test('どこにも一致しなければ空', () => {
    expect(rankTagMatches('zzz', ['cap', 'coil'], self)).toEqual([])
  })
})

describe('tagNeedle', () => {
  test('頭の # と前後の空白を落とし、全角・大小をそろえる', () => {
    expect(tagNeedle('  #ＮＰn ')).toBe('npn')
    expect(tagNeedle('＃抵抗')).toBe('抵抗')
  })

  test('空白だけなら空', () => {
    expect(tagNeedle('   ')).toBe('')
  })
})

describe('filterTagCounts', () => {
  const tags = [
    { tag: 'transistor', count: 9 },
    { tag: 'npn', count: 3 },
    { tag: 'bjt-npn', count: 1 },
  ]

  test('打った語を含むタグだけを、前方一致を先にして返す', () => {
    expect(filterTagCounts('#NP', tags).map((t) => t.tag)).toEqual(['npn', 'bjt-npn'])
  })

  test('語が空なら全件', () => {
    expect(filterTagCounts('', tags)).toHaveLength(3)
  })
})
