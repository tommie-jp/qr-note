import { describe, expect, test } from 'vitest'
import {
  INSTRUMENT_LANGS,
  CIRCUIT_LANG,
  FENCE_LANGUAGES,
  HEALTH_LANG,
  MATRIX_LANG,
  MERMAID_LANG,
  QUIZ_LANG,
  BREADBOARD_LANG,
  PERFBOARD_LANG,
  RENDERED_LANGS,
  isBoardLang,
  isCircuitLang,
  isGuiFenceLang,
  GUI_FENCE_LANGS,
  editDistance,
  suggestFenceLang,
} from './fenceLanguages'

describe('language lists', () => {
  test('補完候補に特別扱いの 7 言語を含む', () => {
    expect(FENCE_LANGUAGES).toContain(CIRCUIT_LANG)
    expect(FENCE_LANGUAGES).toContain(BREADBOARD_LANG)
    expect(FENCE_LANGUAGES).toContain(PERFBOARD_LANG)
    expect(FENCE_LANGUAGES).toContain(MERMAID_LANG)
    expect(FENCE_LANGUAGES).toContain(QUIZ_LANG)
    expect(FENCE_LANGUAGES).toContain(MATRIX_LANG)
    expect(FENCE_LANGUAGES).toContain(HEALTH_LANG)
  })

  test('候補は重複なし', () => {
    expect(new Set(FENCE_LANGUAGES).size).toBe(FENCE_LANGUAGES.length)
  })

  test('描画対象は回路図・実体配線図 2 つ・計器の画面と寸法図 6 つ・mermaid・quiz・matrix・health のみ', () => {
    expect([...RENDERED_LANGS]).toEqual([
      CIRCUIT_LANG,
      BREADBOARD_LANG,
      PERFBOARD_LANG,
      ...INSTRUMENT_LANGS,
      MERMAID_LANG,
      QUIZ_LANG,
      MATRIX_LANG,
      HEALTH_LANG,
    ])
  })

  // 短い名前 (vna・graph・logic) が普通のコード言語を打ち間違い扱いしない
  test('計器の画面の語は、近い綴りの別言語を巻き込まない', () => {
    for (const lang of ['ini', 'lua', 'vba', 'vue', 'graphql', 'grep', 'log']) {
      expect(suggestFenceLang(lang)).toBeNull()
    }
    // 1 文字違いと大文字小文字は、これまでどおり寄せる
    expect(suggestFenceLang('scoope')).toBe('scope')
    expect(suggestFenceLang('VNA')).toBe('vna')
  })

  // 実体配線図は**回路図とは別の一族**。同じ関数で判ると、サーバで描く側 (回路図)
  // にブラウザで描く板が紛れ込む
  test('実体配線図の一族は回路図の一族と混ざらない', () => {
    expect(isBoardLang(BREADBOARD_LANG)).toBe(true)
    expect(isBoardLang(PERFBOARD_LANG)).toBe(true)
    expect(isBoardLang(CIRCUIT_LANG)).toBe(false)
    expect(isBoardLang(undefined)).toBe(false)
  })

  // 綴りが近いと linter が取り違える (上限 2)。board で終わる 2 語は
  // 互いに距離 4、ほかの言語とはもっと遠い
  test('板の 2 語は互いの打ち間違いにならない', () => {
    expect(suggestFenceLang(BREADBOARD_LANG)).toBeNull()
    expect(suggestFenceLang(PERFBOARD_LANG)).toBeNull()
    expect(suggestFenceLang('bredboard')).toBe(BREADBOARD_LANG)
    expect(suggestFenceLang('perfbord')).toBe(PERFBOARD_LANG)
  })

  // 旧記法 (TeX) は描画をやめ、普通のコードブロックになった。中身は YAML では
  // ないので、circuit の打ち間違いとして直させない
  test('旧記法の circuitikz は知らない言語として扱う', () => {
    expect([...RENDERED_LANGS, ...FENCE_LANGUAGES]).not.toContain('circuitikz')
    expect(isCircuitLang('circuitikz')).toBe(false)
    expect(suggestFenceLang('circuitikz')).toBeNull()
    expect(suggestFenceLang('circut')).toBe(CIRCUIT_LANG)
  })

  test('補完候補の他の言語を打ち間違い扱いしない', () => {
    // quiz / matrix / health を描画対象に足したことで、既存の候補語
    // (sql / lua / html など) が「quiz の間違いでは?」と叱られないことを確かめる
    for (const lang of FENCE_LANGUAGES) {
      expect(suggestFenceLang(lang)).toBeNull()
    }
  })
})

describe('editDistance', () => {
  test('同一語は 0', () => {
    expect(editDistance('mermaid', 'mermaid', 2)).toBe(0)
  })

  test('1 文字削除は 1 (circut → circuit)', () => {
    expect(editDistance('circut', 'circuit', 2)).toBe(1)
  })

  test('隣接転置は 1 として数える (mermiad → mermaid)', () => {
    expect(editDistance('mermiad', 'mermaid', 2)).toBe(1)
  })

  test('1 文字置換は 1', () => {
    expect(editDistance('mermayd', 'mermaid', 2)).toBe(1)
  })

  test('上限を超えたら打ち切って max+1 を返す', () => {
    expect(editDistance('rust', 'breadboard', 2)).toBeGreaterThan(2)
  })
})

describe('suggestFenceLang', () => {
  test('1 文字抜けを図の言語として提案する (ユーザーが踏んだ例)', () => {
    expect(suggestFenceLang('circut')).toBe(CIRCUIT_LANG)
  })

  test('入れ替わり誤字を提案する (補完では拾えない例)', () => {
    expect(suggestFenceLang('mermiad')).toBe(MERMAID_LANG)
  })

  test('大文字小文字だけ違うものも正しい綴りを提案する', () => {
    expect(suggestFenceLang('Mermaid')).toBe(MERMAID_LANG)
    expect(suggestFenceLang('Circuit')).toBe(CIRCUIT_LANG)
  })

  test('完全一致は問題なし (null)', () => {
    expect(suggestFenceLang(CIRCUIT_LANG)).toBeNull()
    expect(suggestFenceLang(MERMAID_LANG)).toBeNull()
  })

  test('正当な別言語は放置する (null)', () => {
    for (const lang of ['bash', 'text', 'json', 'python', 'rust', 'go', 'sql']) {
      expect(suggestFenceLang(lang)).toBeNull()
    }
  })

  test('短すぎる語・空は対象外', () => {
    expect(suggestFenceLang('')).toBeNull()
    expect(suggestFenceLang('js')).toBeNull()
  })

  test('遠い綴りは提案しない', () => {
    expect(suggestFenceLang('markdown')).toBeNull()
  })
})

// 図を掴んで動かす殻 (docs/99) で開ける言語。上流の editor を持っていて、
// しかもブラウザで描けるものだけ
describe('isGuiFenceLang', () => {
  // 回路図は YAML の circuit だけ (docs/100 の決め 1)。上流に editor がある
  test('実体配線図の 2 つと回路図 (YAML) が対象', () => {
    expect([...GUI_FENCE_LANGS]).toEqual([BREADBOARD_LANG, PERFBOARD_LANG, CIRCUIT_LANG])
    for (const lang of GUI_FENCE_LANGS) {
      expect(isGuiFenceLang(lang), lang).toBe(true)
    }
  })

  test('旧記法の circuitikz・mermaid・空・綴り違いは対象外', () => {
    for (const lang of ['circuitikz', MERMAID_LANG, '', 'Breadboard', 'Circuit', undefined]) {
      expect(isGuiFenceLang(lang), String(lang)).toBe(false)
    }
  })
})
