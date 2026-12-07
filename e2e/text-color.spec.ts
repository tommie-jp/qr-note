import type { Page } from '@playwright/test'
import {
  clearEditor,
  closePage,
  expect,
  memoEditor,
  newLoggedInPage,
  test,
} from './helpers'
import { e2eNote, removeE2eNote } from './notes'

// 書式メニューの「文字の色」「蛍光ペン」(docs/132-文字色計画.md)。
// 選ぶ → 書式 → 色、で本文に `{red:文字}` が入り、閲覧で色が付くところまでを通す。
// 付け外しの細かい規則は単体 (textColorFormat.test.ts) が見る
const STAMP = Date.now()
const NOTE = e2eNote(14, `color ${STAMP}`)

// 色を掛ける語。本文の 2 行目に置く (1 行目は見出し = 片付けの目印)
const WORD = 'important'

// globals.css の .note-color-red / .note-marker-yellow
const RED = 'rgb(220, 38, 38)'
const MARKER_YELLOW = 'rgb(254, 240, 138)'

// 送信値の正本 (MemoEditor の hidden input)
function memoField(page: Page) {
  return page.locator('input[name="memo"]')
}

function saveButton(page: Page) {
  return page.getByRole('button', { name: '更新', exact: true })
}

// 書式 → 2 枚目 (文字の色 / 蛍光ペン) → 升、の順に押す
async function pickStyle(page: Page, palette: string, name: string): Promise<void> {
  await page.getByRole('button', { name: '書式', exact: true }).click()
  await page.getByRole('menuitem', { name: palette }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
  // 選ぶとメニューは閉じる
  await expect(page.getByRole('menu', { name: '書式' })).toBeHidden()
}

test.describe('文字の色と蛍光ペン', () => {
  test.beforeAll(async ({ browser }) => {
    const page = await newLoggedInPage(browser)
    await removeE2eNote(page, NOTE)
    await closePage(page)
  })

  test.afterAll(async ({ browser }) => {
    const page = await newLoggedInPage(browser)
    await removeE2eNote(page, NOTE)
    await closePage(page)
  })

  test('選んだ文字に色を付け、外し、蛍光ペンに替えて、閲覧で色が付く', async ({ page }) => {
    // Arrange: 2 行の本文を打ち、末尾の語を選ぶ
    await page.goto(`/edit/${NOTE.id}`)
    await expect(saveButton(page)).toBeVisible()
    await clearEditor(page)
    await memoEditor(page).pressSequentially(`${NOTE.heading}\n${WORD}`, { delay: 10 })
    for (let i = 0; i < WORD.length; i++) {
      await page.keyboard.press('Shift+ArrowLeft')
    }

    // Act + Assert: 赤を付ける。本文に記法が入り、編集画面でも赤く見える
    await pickStyle(page, '文字の色', '赤')
    await expect(memoField(page)).toHaveValue(`${NOTE.heading}\n{red:${WORD}}`)
    await expect(memoEditor(page).locator('.note-color-red')).toHaveCSS('color', RED)

    // 同じ色をもう一度押すと外れる (選択は中身に残っている)
    await pickStyle(page, '文字の色', '赤')
    await expect(memoField(page)).toHaveValue(`${NOTE.heading}\n${WORD}`)

    // 付け直してから蛍光ペンを押すと、入れ子にせず名前だけ替わる
    await pickStyle(page, '文字の色', '赤')
    await pickStyle(page, '蛍光ペン', '蛍光黄')
    await expect(memoField(page)).toHaveValue(`${NOTE.heading}\n{bg-yellow:${WORD}}`)

    // 「外す」で記法が消える
    await page.getByRole('button', { name: '書式', exact: true }).click()
    await page.getByRole('menuitem', { name: '蛍光ペン' }).click()
    await page.getByRole('menuitem', { name: '蛍光ペンを外す' }).click()
    await expect(memoField(page)).toHaveValue(`${NOTE.heading}\n${WORD}`)

    // 赤で保存し、閲覧で色を確かめる。記法の文字は出ない
    await pickStyle(page, '文字の色', '赤')
    await saveButton(page).click()
    await expect(page).toHaveURL((url) => url.pathname === `/item/${NOTE.id}`)
    const colored = page.locator('span.note-color-red', { hasText: WORD })
    await expect(colored.first()).toBeVisible()
    await expect(colored.first()).toHaveCSS('color', RED)
    await expect(page.getByText(`{red:${WORD}}`)).toHaveCount(0)
  })

  test('手で書いた日本語の名前と蛍光ペンも、閲覧で色になる', async ({ page }) => {
    // Arrange: 記法を直に打つ。波括弧は自動で閉じられることがあるので insertText で入れる
    await page.goto(`/edit/${NOTE.id}`)
    await expect(saveButton(page)).toBeVisible()
    await clearEditor(page)
    await page.keyboard.insertText(`${NOTE.heading}\n{赤:aka} {蛍光黄:kiiro} {red:**futoi**}`)

    // Act
    await saveButton(page).click()
    await expect(page).toHaveURL((url) => url.pathname === `/item/${NOTE.id}`)

    // Assert
    await expect(page.locator('span.note-color-red', { hasText: 'aka' }).first()).toHaveCSS(
      'color',
      RED,
    )
    await expect(
      page.locator('span.note-marker-yellow', { hasText: 'kiiro' }).first(),
    ).toHaveCSS('background-color', MARKER_YELLOW)
    // 色の中の太字も同じ色 (本文の太字の色に戻らない)
    await expect(page.locator('span.note-color-red strong').first()).toHaveCSS('color', RED)
  })
})
