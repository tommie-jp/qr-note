import { beforeEach, describe, expect, test, vi } from 'vitest'
import { CIRCUIT_LANG, circuitKey } from './fences'

// 1 枚ずつの描画と控えは yaml.test.ts が見る。ここは本文 1 つぶんの束ね方
// (待たない・上限・順番・失敗の畳み方) だけを見る
const renderCircuitYaml = vi.fn()
vi.mock('./yaml', () => ({ renderCircuitYaml: (source: string) => renderCircuitYaml(source) }))

const { planCircuits, renderCircuits } = await import('./cache')

const SVG = '<svg><path/></svg>'
const key = (source: string) => circuitKey(CIRCUIT_LANG, source)
const fence = (source: string) => `\`\`\`circuit\n${source}\n\`\`\``
const TWELVE = Array.from({ length: 12 }, (_, i) => fence(`C${i}`)).join('\n\n')

beforeEach(() => {
  renderCircuitYaml.mockReset().mockResolvedValue({ svg: SVG })
})

describe('planCircuits', () => {
  test('描き上がりを待たずに約束を返す', () => {
    const map = planCircuits(fence('A'))

    expect(map.get(key('A'))).toBeInstanceOf(Promise)
  })

  test('フェンスごとに描いた結果へ解ける', async () => {
    const map = planCircuits(`${fence('A')}\n\n${fence('B')}\n`)

    expect(await map.get(key('A'))).toEqual({ svg: SVG })
    expect(await map.get(key('B'))).toEqual({ svg: SVG })
  })

  test('上限を超えた図は描きにも行かず、理由を返す', async () => {
    const map = planCircuits(TWELVE)
    await Promise.all([...map.values()])

    expect(renderCircuitYaml).toHaveBeenCalledTimes(8)
    expect(map.get(key('C8'))).toEqual({ error: expect.stringContaining('8 個まで') })
  })

  // 旧記法は 2026-12 に描画を削除した。上限の数にも入れない
  test('旧記法の circuitikz フェンスは描かない', () => {
    const map = planCircuits(`\`\`\`circuitikz\n\\draw (0,0);\n\`\`\`\n\n${fence('A')}`)

    expect([...map.keys()]).toEqual([key('A')])
    expect(renderCircuitYaml).toHaveBeenCalledTimes(1)
  })
})

describe('renderCircuits', () => {
  test('すべて描き終えてから返す', async () => {
    const map = await renderCircuits(`${fence('A')}\n\n${fence('B')}\n`)

    expect(map.get(key('A'))).toEqual({ svg: SVG })
    expect(map.get(key('B'))).toEqual({ svg: SVG })
  })

  test('1 枚の失敗は他の図を巻き込まない', async () => {
    renderCircuitYaml.mockResolvedValueOnce({ error: '描けません' })

    const map = await renderCircuits(`${fence('A')}\n\n${fence('B')}\n`)

    expect(map.get(key('A'))).toEqual({ error: '描けません' })
    expect(map.get(key('B'))).toEqual({ svg: SVG })
  })

  test('上限を超えた図も理由つきで入る', async () => {
    const map = await renderCircuits(TWELVE)

    expect(map.get(key('C7'))).toEqual({ svg: SVG })
    expect(map.get(key('C8'))).toEqual({ error: expect.stringContaining('8 個まで') })
  })
})
