import {
  closePage,
  expect,
  hasHorizontalScroll,
  newLoggedInPage,
  searchBox,
  test,
} from './helpers'
import { e2eNote, putE2eNote, removeE2eNote, rowOf, searchResults } from './notes'

// タグ一覧の画面 (docs/06-タグ計画.md §8)。タグそのものを探す入口と絞り込み、
// 検索窓の補完の部分一致を見る

// このノートだけが持つタグ。頭 (zze2etag) でも途中 (tagmid) でも探せる形にする
const note = e2eNote(800, 'タグ一覧')
const TAG = 'zze2etagmid800'
// 絞り込みで外れる側のタグ。CI の DB はタグがこのノートの分しか無いことがあり、
// TAG 1 つだけだと総数も 1 で、件数の行が「1 / N 件」でなく「1 件」になる
const OTHER_TAG = 'zze2eother800'

test.describe('タグ一覧', () => {
  test.beforeAll(async ({ browser }) => {
    const page = await newLoggedInPage(browser)
    await putE2eNote(page, note, `${note.heading}\n\n#${TAG} #${OTHER_TAG}\n`)
    await closePage(page)
  })

  test.afterAll(async ({ browser }) => {
    const page = await newLoggedInPage(browser)
    await removeE2eNote(page, note)
    await closePage(page)
  })

  test('メニューの「タグ一覧」から開け、320px 幅で横スクロールしない', async ({ page }) => {
    // Arrange
    await page.setViewportSize({ width: 320, height: 812 })
    await page.goto('/')

    // Act
    await page.getByRole('button', { name: 'メニュー', exact: true }).click()
    // exact … このノートの見出し (zze2e800 タグ一覧) の行にも部分一致で当たる
    await page.getByRole('link', { name: 'タグ一覧', exact: true }).click()

    // Assert
    await expect(page).toHaveURL(/\/tags$/)
    await expect(page.getByRole('heading', { name: 'タグ一覧', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: new RegExp(`#${TAG}`) })).toBeVisible()
    expect(await hasHorizontalScroll(page)).toBe(false)
  })

  test('途中の文字で絞り込め、札を押すとそのタグの検索になる', async ({ page }) => {
    // Arrange
    await page.goto('/tags')
    const chip = page.getByRole('link', { name: new RegExp(`#${TAG}`) })
    await expect(chip).toBeVisible()

    // Act: タグ名の途中 (tagmid800) だけを打つ
    await page.getByRole('searchbox', { name: 'タグを絞り込む' }).fill('tagmid800')

    // Assert: 残るのはこの 1 件だけ
    await expect(page.getByText(/^1 \/ \d+ 件$/)).toBeVisible()
    await expect(chip).toBeVisible()
    await expect(page.getByRole('link', { name: new RegExp(`#${OTHER_TAG}`) })).toBeHidden()

    // Act
    await chip.click()

    // Assert
    await expect(page).toHaveURL(new RegExp(`\\?q=${encodeURIComponent(`#${TAG}`)}$`))
    await expect(rowOf(page, searchResults(page), note.id)).toBeVisible()
  })

  test('どのタグにも一致しない語では、その旨を出す', async ({ page }) => {
    // Arrange
    await page.goto('/tags')
    await expect(page.getByRole('link', { name: new RegExp(`#${TAG}`) })).toBeVisible()

    // Act
    await page.getByRole('searchbox', { name: 'タグを絞り込む' }).fill('zz-no-such-tag-zz')

    // Assert
    await expect(page.getByText('一致するタグがありません。')).toBeVisible()
  })

  test('検索窓の補完は、タグ名の途中に一致する物も候補に出す', async ({ page }) => {
    // Arrange
    await page.goto('/')
    const box = searchBox(page)
    await expect(box).toBeVisible()

    // Act / Assert: 補完の材料 (GET /api/tags) は後から届き、届く前に打った分には
    // 候補が出ない (SearchFormClient の注)。届くまで打ち直す
    const option = page.getByRole('option', { name: new RegExp(TAG) })
    await expect(async () => {
      await box.fill('')
      await box.pressSequentially('#tagmid800')
      await expect(option).toBeVisible({ timeout: 1_000 })
    }).toPass({ timeout: 20_000 })
  })
})
