import { expect, test } from 'vitest'

import { offlineCircuitMap } from './circuits'
import { CIRCUIT_LANG, circuitKey } from '@/lib/markdown/fenceLanguages'

const SOURCE = 'parts:\n  R1: resistor 1,1 3,1 10k'

// MarkdownView が引く鍵は**言語 + フェンスの中身 (trim 済み)**。
// ここがずれると図を引けず、圏外でだけコードブロックのまま出る
test('言語とフェンスの中身を鍵にしたマップを作る', () => {
  // Act
  const map = offlineCircuitMap([{ source: SOURCE, lang: CIRCUIT_LANG, svg: '<svg id="a"></svg>' }])

  // Assert
  expect(map.get(circuitKey(CIRCUIT_LANG, SOURCE))).toEqual({ svg: '<svg id="a"></svg>' })
})

// 描けなかった図はそもそも運ばれてこない。エラーを作って詰めると圏外で
// 「描画に失敗しました」と出て、本文が悪いように見えてしまう
test('運ばれていない図は引けない (コードブロックとして出る)', () => {
  expect(offlineCircuitMap([]).get(circuitKey(CIRCUIT_LANG, SOURCE))).toBeUndefined()
})
