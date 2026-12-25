import { expect, test } from './helpers'
import { e2eNote, putE2eNote, removeE2eNote } from './notes'

// 回路フェンス (docs/91-回路YAMLフェンス計画.md)。
//
// circuit (YAML) は図になり、TeX で書く旧記法の circuitikz は 2026-12 に描画を
// やめたので、中身がコードブロックで出る (消えない・エラーにならない)
const NOTE = e2eNote(810, 'circuit fence')
const OLD_SOURCE = '\\draw (0,0) to[R] (2,0);'
const MEMO = [
  NOTE.heading,
  '',
  '```circuit',
  'parts:',
  '  R1: resistor 1,1 3,1 10k',
  '```',
  '',
  '```circuitikz',
  OLD_SOURCE,
  '```',
  '',
].join('\n')

test('circuit は図になり、旧記法の circuitikz はコードのまま出る', async ({ page }) => {
  await putE2eNote(page, NOTE, MEMO)
  try {
    // Act
    await page.goto(`/item/${NOTE.id}`)

    // Assert
    const diagram = page.locator('.circuit-diagram svg')
    await expect(diagram).toHaveCount(1)
    await expect(diagram).toContainText('10 kΩ')
    await expect(page.locator('pre code').filter({ hasText: OLD_SOURCE })).toBeVisible()
    await expect(page.getByText('回路図のエラー')).toHaveCount(0)
  } finally {
    await removeE2eNote(page, NOTE)
  }
})
