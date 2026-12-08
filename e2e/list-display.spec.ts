import type { Page } from '@playwright/test'
import { BASE_URL } from './env'
import { closePage, expect, expectHydrated, newLoggedInPage, test } from './helpers'
import { solidPng } from './imageBytes'
import { e2eNote, openSearch, putE2eNote, removeE2eNote, rowOf } from './notes'

// 検索結果の表示 (docs/135)。レイアウト (リスト / グリッド / 画像) と、行に出す
// 項目 (画像・日付・タグ・本文) を 2 つの cookie (view・fields) に持つ。
//
// 確かめるのは 3 つ:
//   - 旧い cookie (view=medium) の端末は、タグの出たリストで開く (読み替え)
//   - 項目のチェックは押した瞬間に一覧へ効き、メニューは開いたまま
//   - チェックは cookie に残り、読み込み直しても続く
const TAG = 'e2edisp'
const NOTE = e2eNote(600, 'listdisplay')
const BODY = '表示の項目を確かめる本文'
// 画像を 1 枚入れて、顔を画像のサムネにする。画像の無いノートの顔は
// ノート全体の縮小プレビューで、その中にも本文の文字が描かれる (本文の
// 項目を切っても文字が見つかってしまう)
const IMAGES_PATH = '/api/images'
const IMAGE = '00000000-0000-4000-8000-000000000600.png'
const MEMO = `${NOTE.heading}\n${BODY}\n#${TAG}\n![](${IMAGES_PATH}/${IMAGE})\n`

async function serveImage(page: Page): Promise<void> {
  const png = solidPng(64, 64, [200, 80, 40])
  await page.context().route(
    (url) => url.pathname.startsWith(`${IMAGES_PATH}/${IMAGE}`),
    (route) => route.fulfill({ contentType: 'image/png', body: png }),
  )
}

// cookie の値。Next は書くときに : と | を %3A・%7C に符号化し、読むときに戻す
async function cookieValue(page: Page, name: string): Promise<string | undefined> {
  const value = (await page.context().cookies()).find((c) => c.name === name)?.value
  return value === undefined ? undefined : decodeURIComponent(value)
}

async function setCookies(page: Page, cookies: Record<string, string>): Promise<void> {
  await serveImage(page)
  await page.context().addCookies(
    Object.entries(cookies).map(([name, value]) => ({ name, value, url: BASE_URL })),
  )
}

test.describe('検索結果の表示 (レイアウトと出す項目)', () => {
  test.beforeAll(async ({ browser }) => {
    const page = await newLoggedInPage(browser)
    await putE2eNote(page, NOTE, MEMO)
    await closePage(page)
  })

  test.afterAll(async ({ browser }) => {
    const page = await newLoggedInPage(browser)
    await removeE2eNote(page, NOTE)
    await closePage(page)
  })

  test('旧い cookie の 中 (medium) はタグの出たリストで開く', async ({ page }) => {
    // Arrange: fields の無い、この変更より前の端末
    await setCookies(page, { view: 'medium', panes: '1' })

    // Act
    const results = await openSearch(page, NOTE.key)

    // Assert
    await expect(results.getByRole('button', { name: /^表示: リスト/ })).toBeVisible()
    const row = rowOf(page, results, NOTE.id)
    await expect(row.getByRole('link', { name: `#${TAG}` })).toBeVisible()
    await expect(row.getByText(BODY)).toHaveCount(0)
  })

  test('項目のチェックは押した瞬間に効き、メニューは閉じず、読み込み直しても残る', async ({ page }) => {
    // Arrange: 既定のリスト (画像だけ)
    await setCookies(page, { view: 'list', fields: 'list:img|grid:img.tags.body', panes: '1' })
    const results = await openSearch(page, NOTE.key)
    const row = rowOf(page, results, NOTE.id)
    await expect(row.getByText(BODY)).toHaveCount(0)
    const toggle = results.getByRole('button', { name: /^表示: リスト/ })
    await expectHydrated(toggle)

    // Act: 長押しでメニューを開き、本文と日付を入れる
    await toggle.click({ delay: 700 })
    const menu = page.getByRole('menu', { name: '表示' })
    await expect(menu).toBeVisible()
    await menu.getByRole('menuitemcheckbox', { name: '本文' }).click()
    await menu.getByRole('menuitemcheckbox', { name: '日付' }).click()

    // Assert: 一覧がその場で変わり、メニューは開いたまま
    await expect(row.getByText(BODY)).toBeVisible()
    await expect(row.locator('time')).toHaveAttribute('title', '更新日')
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitemcheckbox', { name: '本文' })).toHaveAttribute('aria-checked', 'true')

    // Assert: 保存され、読み込み直しても残る (グリッドの項目は変えていない)
    await expect
      .poll(() => cookieValue(page, 'fields'))
      .toBe('list:img.date.body|grid:img.tags.body')
    await page.reload()
    await expect(rowOf(page, results, NOTE.id).getByText(BODY)).toBeVisible()
  })

  test('レイアウトを替えても、それぞれの項目を覚えている', async ({ page }) => {
    // Arrange: リストは題だけ、グリッドは本文あり
    await setCookies(page, { view: 'list', fields: 'list:|grid:body', panes: '1' })
    const results = await openSearch(page, NOTE.key)
    const toggle = results.getByRole('button', { name: /^表示: リスト/ })
    await expectHydrated(toggle)
    await expect(rowOf(page, results, NOTE.id).getByText(BODY)).toHaveCount(0)

    // Act: 短く押すと リスト → グリッド
    await toggle.click()

    // Assert
    await expect(results.getByRole('button', { name: /^表示: グリッド/ })).toBeVisible()
    await expect(rowOf(page, results, NOTE.id).getByText(BODY)).toBeVisible()
    await expect
      .poll(() => cookieValue(page, 'view'))
      .toBe('grid')
  })

  // チェックは行の高さを変えるので、一覧を送った状態ではスクロールが起きる
  // (スクロールアンカリング・底の切り詰め)。見出し行のメニューは画面座標に
  // 固定してあり、スクロールで閉じる作りなので、押した直後の分は除く
  test('チェックを押した直後のスクロールでは閉じず、利用者のスクロールでは閉じる', async ({ page }) => {
    // Arrange
    await setCookies(page, { view: 'list', fields: 'list:img|grid:img.tags.body', panes: '1' })
    const results = await openSearch(page, NOTE.key)
    const toggle = results.getByRole('button', { name: /^表示: リスト/ })
    await expectHydrated(toggle)
    await toggle.click({ delay: 700 })
    const menu = page.getByRole('menu', { name: '表示' })
    await expect(menu).toBeVisible()

    // Act: 押した直後に起きたスクロール
    await menu.getByRole('menuitemcheckbox', { name: 'タグ' }).click()
    await page.evaluate(() => window.dispatchEvent(new Event('scroll')))

    // Assert
    await expect(menu).toBeVisible()

    // Act: しばらく経ってからのスクロール (利用者が一覧を送った)
    await page.waitForTimeout(1_500)
    await page.evaluate(() => window.dispatchEvent(new Event('scroll')))

    // Assert
    await expect(menu).toBeHidden()
  })
})
