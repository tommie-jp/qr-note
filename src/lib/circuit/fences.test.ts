import { describe, expect, test } from 'vitest'
import { extractCircuitFences } from './fences'

const sourcesOf = (md: string) => extractCircuitFences(md).map((fence) => fence.source)

describe('extractCircuitFences', () => {
  test('言語と中身を本文に出てくる順で返す', () => {
    const md = '前置き\n\n```circuit\nA\n```\n\n```mermaid\nX\n```\n\n```circuit\nB\n```\n'
    expect(extractCircuitFences(md)).toEqual([
      { lang: 'circuit', source: 'A' },
      { lang: 'circuit', source: 'B' },
    ])
  })

  test('ほかの言語は取り出さない (旧記法の circuitikz も)', () => {
    const md = '```mermaid\ngraph TD;\n```\n\n```bash\nls\n```\n\n```circuitikz\n\\draw;\n```\n'
    expect(extractCircuitFences(md)).toEqual([])
  })

  test('同じ中身は 1 つにまとめる', () => {
    expect(sourcesOf('```circuit\nA\n```\n\n```circuit\nA\n```\n')).toEqual(['A'])
  })

  test('空のフェンスは捨てる', () => {
    expect(sourcesOf('```circuit\n\n```\n\n```circuit\nA\n```\n')).toEqual(['A'])
  })

  test('リストや引用の中のフェンスも見つける', () => {
    expect(sourcesOf('- 項目\n\n  ```circuit\n  A\n  ```\n')).toEqual(['A'])
  })

  // インデントや言語指定の揺れは react-markdown と同じ解釈にしたいので
  // 正規表現ではなく remark でパースしている
  test('大きなコードフェンスの中の circuit は数えない', () => {
    expect(sourcesOf('````markdown\n```circuit\nA\n```\n````\n')).toEqual([])
  })

  test('フェンスの無い本文は空', () => {
    expect(sourcesOf('ただのメモ #タグ')).toEqual([])
  })
})
