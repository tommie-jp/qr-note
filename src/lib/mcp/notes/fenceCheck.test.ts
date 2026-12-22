import { describe, expect, test } from 'vitest'
import { addedFences, checkableFences, checkFence } from './fenceCheck'

const RC = `title: RC ローパス
parts:
  IN:  port 1,1
  R1:  resistor 1,1 2,1 10k
  C1:  capacitor 2,1 2,2 100n
  OUT: port 3,1
  G1:  ground 2,2
wires:
  - 2,1 -- 3,1`

const fence = (lang: string, source: string) => `\`\`\`${lang}\n${source}\n\`\`\``

describe('checkFence', () => {
  test('読める回路図はエラーなし', async () => {
    expect((await checkFence('circuit', RC)).errors).toEqual([])
  })

  test('読めない部品は行番号つきのエラー', async () => {
    const { errors } = await checkFence('circuit', 'parts:\n  R1: resistor 1,1 2,1 10k\n  X1: nothing 3,1')
    expect(errors.join('\n')).toContain('3 行目')
  })

  test('図を 1 つも組めなければエラー', async () => {
    expect((await checkFence('circuit', '')).errors).not.toEqual([])
  })

  test('実体配線図の知らない部品はエラー', async () => {
    const { errors } = await checkFence('breadboard', 'parts:\n  Z1: nothing a1')
    expect(errors.join('\n')).toContain('2 行目')
  })

  test('添付のデータが無いのは警告に留める (添付はここからは読めない)', async () => {
    const result = await checkFence('graph', 'data: x.csv')
    expect(result.errors).toEqual([])
    expect(result.warnings.join('\n')).toContain('x.csv')
  })

  test.each([
    ['1 行が長すぎる', `parts:\n  R1: resistor ${'x'.repeat(1001)}`],
    ['フェンスが大きすぎる', 'a: 1\n'.repeat(5000)],
  ])('%s ものは描かずに断る', async (_label, source) => {
    const { errors } = await checkFence('circuit', source)
    expect(errors).toHaveLength(1)
  })
})

describe('addedFences', () => {
  test('前の本文に無いフェンスだけ返す', () => {
    const before = fence('circuit', 'parts: {}')
    const after = `${before}\n\n${fence('breadboard', 'parts: {}')}\n\n${fence('circuit', RC)}`
    expect(addedFences(before, after).map((f) => f.lang)).toEqual(['breadboard', 'circuit'])
  })

  test('検査するのは circuit と実体配線図・計器の画面だけ', () => {
    const memo = [fence('circuitikz', '\\draw'), fence('bash', 'ls'), fence('mermaid', 'graph TD'), fence('vna', 'a: 1')]
    expect(checkableFences(memo.join('\n\n')).map((f) => f.lang)).toEqual(['vna'])
  })
})
