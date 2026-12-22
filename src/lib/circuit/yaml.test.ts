import { beforeEach, describe, expect, test, vi } from 'vitest'

// DB だけを差し替えて、compile → 仕上げ → キャッシュの分岐を見る。
// circuit-fence は本物を使う (同期の純関数で TeX も起動しない。差し替えると
// 「どの版でどう返るか」というこの層の要点が見えなくなる)
const findUnique = vi.fn()
const create = vi.fn()

vi.mock('../db', () => ({
  prisma: {
    circuitSvg: {
      findUnique: (...a: unknown[]) => findUnique(...a),
      create: (...a: unknown[]) => create(...a),
    },
  },
}))

const { renderCircuitYaml, circuitYamlHash } = await import('./yaml')

// 描けるいちばん短い図
const SOURCE = `parts:
  R1: resistor 1,1 3,1 10k`

beforeEach(() => {
  vi.clearAllMocks()
  findUnique.mockResolvedValue(null)
  create.mockResolvedValue({})
})

describe('renderCircuitYaml', () => {
  test('YAML から SVG を描き、仕上げて控える', async () => {
    const result = await renderCircuitYaml(SOURCE)

    const svg = 'svg' in result ? result.svg : ''
    // 部品の値が字として入っている (core が自前で描く)
    expect(svg).toContain('10 kΩ')
    // 仕上げが当たっている: 刻印 (markSvg) と、地の文字色への塗り替え
    expect(svg).toContain('data-circuit-fence=')
    expect(svg).toContain('currentColor')
    // TeX の字体は要らない
    expect(svg).not.toContain('@import')
    expect(create).toHaveBeenCalledWith({ data: { hash: circuitYamlHash(SOURCE), svg } })
  })

  test('読めなかった行は行番号つきのエラーにする', async () => {
    const result = await renderCircuitYaml(`parts:
  R1: resistor 1,1 zz9 10k`)

    expect('error' in result).toBe(true)
    expect('error' in result && result.error).toMatch(/2 行目/)
    // 図が無いので控えも作らない
    expect(create).not.toHaveBeenCalled()
  })

  test('キャッシュにあれば控えを返し、書き直さない', async () => {
    findUnique.mockResolvedValue({ svg: '<svg data-circuit-fence="x"></svg>' })

    const result = await renderCircuitYaml(SOURCE)

    expect('svg' in result && result.svg).toContain('data-circuit-fence="x"')
    expect(create).not.toHaveBeenCalled()
  })

  test('利用者の字はタグにならない', async () => {
    const result = await renderCircuitYaml(`${SOURCE}
notes:
  - text 5,1: <script>alert(1)</script> & "x"`)

    const svg = 'svg' in result ? result.svg : ''
    expect(svg).toContain('&lt;script')
    expect(svg).not.toContain('<script')
  })

  test('キャッシュの鍵は改行コードの違いを吸収する', () => {
    const hash = circuitYamlHash(SOURCE)

    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    // 閲覧は DB の本文そのまま (CRLF が残りうる)、編集プレビューは
    // CodeMirror が LF に揃えた後。同じ図を 2 度描かせない
    expect(circuitYamlHash(SOURCE.replace(/\n/g, '\r\n'))).toBe(hash)
  })

  test('circuitikz フェンスと鍵がぶつからない', async () => {
    const { circuitHash } = await import('./hash')

    // 同じ本文でも言語が違えば別の図。版の綴りが違うので鍵も分かれる
    expect(circuitYamlHash(SOURCE)).not.toBe(circuitHash(SOURCE))
  })
})

describe('お知らせ (notices)', () => {
  // 効かなかった指定 (グリッドを出していないのに grid-to を書いた)。
  // 図は問題なく描けるが、書いたとおりには出ていないので伝える
  const AMBIGUOUS = `parts:
  R1: resistor 1,1 3,1 10k
style:
  grid-to: 5,5`

  test('図は描けるが伝えたいことがあれば notices に載せる', async () => {
    const result = await renderCircuitYaml(AMBIGUOUS)

    expect('svg' in result).toBe(true)
    expect(result.notices?.length ?? 0).toBeGreaterThan(0)
    expect(result.notices?.[0]?.message).toBeTruthy()
  })

  test('style: debug: off の図は notices を出さない', async () => {
    const result = await renderCircuitYaml(`${AMBIGUOUS}
  debug: off`)

    expect('svg' in result).toBe(true)
    // 承知のうえでそう書いた図なので黙る。**数えてはいる** (compileCircuit は
    // 返し続ける) が、出すかどうかを決めるのはこちら側の仕事
    expect(result.notices ?? []).toEqual([])
  })

  test('debug: off でも読めなかった行は必ず出す', async () => {
    const result = await renderCircuitYaml(`style:
  debug: off
parts:
  R1: resistor 1,1 zz9 10k`)

    expect('error' in result).toBe(true)
  })
})

describe('読めたところまで描く (circuit-fence 0.8.0)', () => {
  // 2 つのうち 1 つだけ読めない。読めた側で図は組めるので描く。
  // **1 つも組めない図 (上の「読めなかった行は…」) とは分かれる** —
  // あちらは svg が null で、描くものが無い
  const PARTIAL = `parts:
  R1: resistor 1,1 3,1 10k
  R2: resistor 1,2 zz9 1k`

  test('読めなかった行があっても、描けたところまで描く', async () => {
    const result = await renderCircuitYaml(PARTIAL)

    // 読めた部品だけの図が出る
    expect('svg' in result && result.svg).toContain('10 kΩ')
  })

  test('読めなかった行は errors に行番号つきで載せる', async () => {
    const result = await renderCircuitYaml(PARTIAL)

    expect('svg' in result && result.errors).toHaveLength(1)
    expect('svg' in result && result.errors?.[0]?.line).toBe(3)
    expect('svg' in result && result.errors?.[0]?.message).toMatch(/zz9/)
  })

  test('debug: off で伏せられるのは notices だけで、読めなかった行は残る', async () => {
    const result = await renderCircuitYaml(`style:
  debug: off
${PARTIAL}`)

    // 承知のうえで黙らせられるのは「思ったとおりに出ない」だけ。
    // 読めなかった行は直さないと図が変わらないので、伏せる対象ではない
    expect('svg' in result).toBe(true)
    expect('svg' in result && result.errors).toHaveLength(1)
    expect(result.notices ?? []).toEqual([])
  })

  test('仕上げた図が出せないときも、読めなかった行は残す', async () => {
    // 控えが検査に落ちる (検査を厳しくした後の古い行など)
    findUnique.mockResolvedValue({ svg: '<svg><script/></svg>' })

    const result = await renderCircuitYaml(PARTIAL)

    expect('error' in result && result.error).toMatch(/<script>/)
    expect('error' in result && result.error).toMatch(/3 行目/)
  })

  test('全部読めた図には errors を付けない', async () => {
    const result = await renderCircuitYaml(SOURCE)

    expect('svg' in result && (result.errors ?? [])).toEqual([])
  })
})

// 描画はアプリのプロセス内で走り、打ち切りが無い。重すぎる入力と出力は
// 大きさで断る (実物の図は最大でも SVG 12 万字・1 行 86 字)
describe('重すぎる図は出さない', () => {
  test('長すぎる行は行番号つきで断る', async () => {
    const result = await renderCircuitYaml(`${SOURCE}
# ${'x'.repeat(1000)}`)

    expect('error' in result && result.error).toMatch(/^3 行目: .*長すぎ/)
  })

  test('空白が長く続く行は断る (コアの行の抜き出しが 2 乗の時間になる)', async () => {
    const result = await renderCircuitYaml(`${SOURCE}
#${' '.repeat(101)}x`)

    expect('error' in result && result.error).toMatch(/^3 行目: /)
  })

  test('書き出しの注釈で膨れた図は、仕上げも控えもしない', async () => {
    const result = await renderCircuitYaml(
      `${SOURCE}\nnotes:\n${'  - source 1,3\n'.repeat(20)}${'# 0123456789\n'.repeat(500)}`,
    )

    expect('error' in result && result.error).toMatch(/大きすぎ/)
    expect(create).not.toHaveBeenCalled()
  })
})

// docs/91 §2 で「実装時にもテストとして残す」と決めた検査。
//
// 注釈 (`notes:`) の日本語と色は core が SVG へ直接書く。**assertSafeCircuitSvg
// だけが関門**なので、core が出す要素や属性が許可リストから外れた日にここで止まる
describe('注釈とグリッドを含む SVG が許可リストを通る', () => {
  test('日本語の注釈・色・グリッドつきでも描ける', async () => {
    const result = await renderCircuitYaml(`parts:
  R1: resistor 1,1 3,1 10k
style:
  grid: on
notes:
  - text 5,1: 抵抗にかかる電圧
  - circle R1 red`)

    expect(result).not.toHaveProperty('error')
    expect('svg' in result && result.errors).toEqual([])
    expect('svg' in result && result.svg).toContain('抵抗にかかる電圧')
  })
})
