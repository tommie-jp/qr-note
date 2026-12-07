import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import {
  MARKER_COLORS,
  TEXT_COLORS,
  TEXT_STYLES,
  findTextStyles,
  stripTextStyles,
  textStyleByName,
} from './textColor'

const bodies = (text: string) =>
  findTextStyles(text).map((span) => [span.style.key, text.slice(span.bodyStart, span.bodyEnd)])

describe('色の表', () => {
  test('文字の色は 24、蛍光ペンは 6', () => {
    expect(TEXT_COLORS).toHaveLength(24)
    expect(MARKER_COLORS).toHaveLength(6)
  })

  test('名前は英語・日本語とも重ならない (どの色か 1 つに決まる)', () => {
    const names = TEXT_STYLES.flatMap((style) => [style.key, style.ja])
    expect(new Set(names).size).toBe(names.length)
  })

  test('英語でも日本語でも同じ色を引ける', () => {
    expect(textStyleByName('red')).toBe(textStyleByName('赤'))
    expect(textStyleByName('bg-yellow')).toBe(textStyleByName('蛍光黄'))
    expect(textStyleByName('bg-yellow')?.kind).toBe('marker')
    expect(textStyleByName('reddish')).toBeUndefined()
  })

  // 色の値は CSS にしか無い。表に足して CSS を忘れると、記法は消えるのに
  // 色が付かない (閲覧でただの文字に見える) ので、ここで揃いを見る
  test('どの class も globals.css に定義がある', () => {
    const css = readFileSync(
      fileURLToPath(new URL('../../app/globals.css', import.meta.url)),
      'utf8',
    )
    for (const style of TEXT_STYLES) {
      expect(css, style.className).toContain(`.${style.className} {`)
    }
  })
})

describe('findTextStyles', () => {
  test('英語の名前', () => {
    expect(bodies('これは {red:重要} です')).toEqual([['red', '重要']])
  })

  test('日本語の名前', () => {
    expect(bodies('これは {赤:重要} です')).toEqual([['red', '重要']])
    expect(bodies('{青緑:a} と {青:b}')).toEqual([
      ['teal', 'a'],
      ['blue', 'b'],
    ])
  })

  test('蛍光ペン', () => {
    expect(bodies('{bg-yellow:ここ} と {蛍光桃:そこ}')).toEqual([
      ['bg-yellow', 'ここ'],
      ['bg-pink', 'そこ'],
    ])
  })

  test('位置は記法ごとの範囲と中身の範囲', () => {
    const [span] = findTextStyles('ab{red:cd}ef')
    expect(span).toMatchObject({ start: 2, end: 10, bodyStart: 7, bodyEnd: 9, name: 'red' })
  })

  test('表に無い名前は拾わない (本文の波括弧を食わない)', () => {
    expect(bodies('{a: 1} {foo:bar} {RED:x}')).toEqual([])
  })

  test('全角のコロンは記法にしない', () => {
    expect(bodies('{赤：重要}')).toEqual([])
  })

  test('空は記法にしない (書きかけを消さない)', () => {
    expect(bodies('{red:}')).toEqual([])
  })

  test('閉じ忘れは拾わない。行もまたがない', () => {
    expect(bodies('{red:閉じない')).toEqual([])
    expect(bodies('{red:1 行目\n2 行目}')).toEqual([])
  })

  test('閉じ忘れの後ろの色は拾う', () => {
    expect(bodies('{red:閉じない\n{blue:次}')).toEqual([['blue', '次']])
  })

  test('最初の } で閉じる。中に { があれば記法にしない (入れ子は作らない)', () => {
    expect(bodies('{red:a}b}')).toEqual([['red', 'a']])
    expect(bodies('{red:a {blue:b} c}')).toEqual([['blue', 'b']])
  })

  test('skip の中の波括弧は数えない (数式・コード)', () => {
    const text = '{red:$\\frac{a}{b}$ です}'
    const from = text.indexOf('$')
    const to = text.lastIndexOf('$') + 1
    expect(findTextStyles(text, [{ from, to }])).toHaveLength(1)
    expect(findTextStyles(text)).toHaveLength(0)
  })

  test('skip の中で始まる記法は拾わない', () => {
    const text = '`{red:x}`'
    expect(findTextStyles(text, [{ from: 0, to: text.length }])).toEqual([])
  })
})

describe('stripTextStyles', () => {
  test('記法だけ落として中身を残す', () => {
    expect(stripTextStyles('これは {red:重要} で {蛍光黄:注意} です')).toBe(
      'これは 重要 で 注意 です',
    )
  })

  test('記法でない波括弧はそのまま', () => {
    expect(stripTextStyles('{a: 1} {red:}')).toBe('{a: 1} {red:}')
  })
})
