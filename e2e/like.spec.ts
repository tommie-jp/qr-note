import type { Locator, Page } from '@playwright/test'
import { BASE_URL } from './env'
import {
  closePage,
  expect,
  expectHydrated,
  newLoggedInPage,
  openNoteChrome,
  test,
} from './helpers'
import {
  type E2eNote,
  e2eNote,
  noteName,
  openSearch,
  putE2eNote,
  removeE2eNote,
  rowOf,
  searchResults,
} from './notes'

// いいね (docs/136-いいね計画.md)。
//
// 確かめるのは 4 つ:
//   - 行の ⋯ メニューで付けると、行に印が付き、一覧の先頭へ寄る
//   - 並び順のメニューの「いいねを上に」を切ると元の並びへ戻り、cookie に残る
//   - ノートの見出しのトグルでも付け外しでき、`is:liked` で絞れる
//   - 付け外しで更新日時が動かない
const TAG = 'e2elike'
// 先に保存した OLD が更新順では下、後から保存した NEW が上
const OLD = e2eNote(700, 'like old')
const NEW = e2eNote(701, 'like new')

function memoOf(note: E2eNote): string {
  return `${note.heading}\n#${TAG}\n`
}

// 一覧に並んだ順の id (この spec の 2 件だけ)
async function orderOf(page: Page, results: Locator): Promise<string[]> {
  const hrefs = await results
    .getByRole('listitem')
    .locator(`a[data-client-note][href^="/item/"]`)
    .evaluateAll((links) => links.map((a) => a.getAttribute('href') ?? ''))
  return hrefs
    .map((href) => href.slice('/item/'.length).split('?')[0])
    .filter((id) => id === OLD.id || id === NEW.id)
}

async function openList(page: Page): Promise<Locator> {
  return openSearch(page, `#${TAG}`)
}

async function likeFromRowMenu(page: Page, results: Locator, note: E2eNote, label: string) {
  const row = rowOf(page, results, note.id)
  const trigger = row.getByRole('button', { name: `${noteName(note)}の操作`, exact: true })
  await expectHydrated(trigger)
  await trigger.click()
  await page
    .getByRole('menu', { name: `${noteName(note)}の操作`, exact: true })
    .getByRole('menuitem', { name: label, exact: true })
    .click()
}

async function updatedAtOf(page: Page, note: E2eNote): Promise<string> {
  const response = await page.request.get(`/api/items/${note.id}`)
  expect(response.status()).toBe(200)
  const body = (await response.json()) as { data: { item: { updatedAt: string } } }
  return body.data.item.updatedAt
}

test.describe('いいね', () => {
  test.beforeEach(async ({ browser }) => {
    const page = await newLoggedInPage(browser)
    await putE2eNote(page, OLD, memoOf(OLD))
    await putE2eNote(page, NEW, memoOf(NEW))
    await closePage(page)
  })

  test.afterEach(async ({ browser }) => {
    const page = await newLoggedInPage(browser)
    await removeE2eNote(page, OLD)
    await removeE2eNote(page, NEW)
    await closePage(page)
  })

  test('行の ⋯ で付けると印が付いて先頭へ寄り、「いいねを上に」を切ると元の並びへ戻る', async ({ page }) => {
    // Arrange: 1 ペイン・更新順。いいねが無ければ新しい NEW が上
    await page.context().addCookies(
      [
        ['panes', '1'],
        ['sort', 'updated'],
      ].map(([name, value]) => ({ name, value, url: BASE_URL })),
    )
    const results = await openList(page)
    await expect.poll(() => orderOf(page, results)).toEqual([NEW.id, OLD.id])
    const before = await updatedAtOf(page, OLD)

    // Act: 下に居る OLD にいいねを付ける
    await likeFromRowMenu(page, results, OLD, 'いいね')

    // Assert: 印が付き、OLD が先頭へ。更新日時は動かない
    const oldRow = rowOf(page, results, OLD.id)
    await expect(oldRow.getByRole('img', { name: 'いいね', exact: true })).toBeVisible()
    await expect.poll(() => orderOf(page, results)).toEqual([OLD.id, NEW.id])
    expect(await updatedAtOf(page, OLD)).toBe(before)
    await expect(
      rowOf(page, results, NEW.id).getByRole('img', { name: 'いいね', exact: true }),
    ).toHaveCount(0)

    // Act: 並び順の釦を長押しして「いいねを上に」を切る
    const sortButton = page.getByRole('button', { name: /^並び順: / })
    await expectHydrated(sortButton)
    await sortButton.click({ delay: 700 })
    const toggle = page
      .getByRole('menu', { name: '並び順', exact: true })
      .getByRole('menuitemcheckbox', { name: 'いいねを上に', exact: true })
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await toggle.click()

    // Assert: 更新順どおりへ戻る (印は残る)。メニューは開いたまま、cookie に残る
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await expect.poll(() => orderOf(page, results)).toEqual([NEW.id, OLD.id])
    await expect(oldRow.getByRole('img', { name: 'いいね', exact: true })).toBeVisible()
    const cookie = (await page.context().cookies()).find((c) => c.name === 'likedFirst')
    expect(cookie?.value).toBe('0')

    // Act / Assert: 読み込み直しても切のまま
    await page.reload()
    await expect.poll(() => orderOf(page, searchResults(page))).toEqual([NEW.id, OLD.id])
  })

  test('行の ⋯ の「いいねを外す」で印が消える', async ({ page }) => {
    // Arrange
    await page.context().addCookies([{ name: 'panes', value: '1', url: BASE_URL }])
    const put = await page.request.put(`/api/items/${OLD.id}/like`, { data: { liked: true } })
    expect(put.status()).toBe(200)
    const results = await openList(page)
    const row = rowOf(page, results, OLD.id)
    await expect(row.getByRole('img', { name: 'いいね', exact: true })).toBeVisible()

    // Act
    await likeFromRowMenu(page, results, OLD, 'いいねを外す')

    // Assert
    await expect(row.getByRole('img', { name: 'いいね', exact: true })).toHaveCount(0)
  })

  test('ノートの見出しのトグルで付け外しでき、is:liked で絞れる', async ({ page }) => {
    // Arrange
    // 見出し行は「ノートの操作」の中に畳まれている (docs/108)
    await page.goto(`/item/${NEW.id}`)
    await openNoteChrome(page)
    const toggle = page.getByRole('button', { name: 'いいね', exact: true })
    await expectHydrated(toggle)
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')

    // Act
    await toggle.click()

    // Assert: 付いた。絞り込みには NEW だけが出る
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    const results = await openSearch(page, `#${TAG} is:liked`)
    await expect.poll(() => orderOf(page, results)).toEqual([NEW.id])

    // Act: 外す
    await page.goto(`/item/${NEW.id}`)
    await openNoteChrome(page)
    const again = page.getByRole('button', { name: 'いいね', exact: true })
    await expectHydrated(again)
    await expect(again).toHaveAttribute('aria-pressed', 'true')
    await again.click()

    // Assert
    await expect(again).toHaveAttribute('aria-pressed', 'false')
    const none = await openSearch(page, `#${TAG} is:liked`)
    await expect.poll(() => orderOf(page, none)).toEqual([])
  })
})
