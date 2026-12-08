import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import {
  clearEditor,
  closePage,
  expect,
  memoEditor,
  newLoggedInPage,
  test,
} from './helpers'
import { solidPng } from './imageBytes'
import { e2eNote, putE2eNote, removeE2eNote } from './notes'

// 外部の画像・動画の URL を本文で表示する (docs/133-外部メディア表示計画.md)。
// 外部ホストには依存させない — 存在しないホスト名 (.invalid) を route で横取りして配る。
// 記法の付け外しの細かい規則は単体 (embedUrlFormat.test.ts) が見る
const STAMP = Date.now()
const NOTE = e2eNote(16, `external ${STAMP}`)

const HOST = 'https://media.e2e.invalid'
const IMAGE_URL = `${HOST}/photo.png`
const MISSING_URL = `${HOST}/missing.png`
const VIDEO_URL = `${HOST}/clip.webm`

const PNG = solidPng(40, 30, [30, 120, 200])
const CLIP = readFileSync(path.join(__dirname, 'fixtures', 'slideshow-clip.webm'))

// 外部ホストへの要求を横取りする。届いた Referer を控えて返す
async function serveExternal(page: Page): Promise<Map<string, string | undefined>> {
  const referers = new Map<string, string | undefined>()
  await page.route(`${HOST}/**`, async (route) => {
    const url = route.request().url()
    referers.set(new URL(url).pathname, route.request().headers()['referer'])
    if (url.startsWith(IMAGE_URL)) {
      await route.fulfill({ status: 200, contentType: 'image/png', body: PNG })
    } else if (url.startsWith(VIDEO_URL)) {
      await route.fulfill({ status: 200, contentType: 'video/webm', body: CLIP })
    } else {
      await route.fulfill({ status: 404, body: 'not found' })
    }
  })
  return referers
}

// 送信値の正本 (MemoEditor の hidden input)
function memoField(page: Page) {
  return page.locator('input[name="memo"]')
}

// 文字の貼り付け。クリップボードの権限に頼らず、貼り付けの事件を直に起こす
async function pasteText(page: Page, text: string): Promise<void> {
  await memoEditor(page).evaluate((el, value) => {
    const data = new DataTransfer()
    data.setData('text/plain', value)
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  }, text)
}

test.describe('外部の画像・動画の表示', () => {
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

  test('包んだ URL は表示し、読めない物はリンクに戻し、素の URL はリンクのまま', async ({
    page,
  }) => {
    // Arrange
    const referers = await serveExternal(page)
    await putE2eNote(
      page,
      NOTE,
      [
        NOTE.heading,
        '',
        `![写真](${IMAGE_URL})`,
        '',
        `![](${MISSING_URL})`,
        '',
        `![|300](${VIDEO_URL})`,
        '',
        `${HOST}/bare.png`,
      ].join('\n'),
    )

    // Act
    await page.goto(`/item/${NOTE.id}`)

    // Assert: 画像は読めて、参照元は送っていない
    const photo = page.locator(`img[src="${IMAGE_URL}"]`).first()
    await expect(photo).toBeVisible()
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(40)
    expect(referers.get('/photo.png')).toBeUndefined()

    // 読めなかった画像は URL のリンクになる
    await expect(page.locator(`a[href="${MISSING_URL}"]`).first()).toBeVisible()
    await expect(page.locator(`img[src="${MISSING_URL}"]`)).toHaveCount(0)

    // 動画は最初のコマの指定つきで読み込まれ、「元を開く」が出る
    const video = page.locator(`video[src="${VIDEO_URL}#t=0.001"]`).first()
    await expect(video).toBeVisible()
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0)
    await expect(page.getByRole('link', { name: '元を開く' }).first()).toBeVisible()

    // 素の URL は取りに行かず、リンクのまま
    await expect(page.locator(`a[href="${HOST}/bare.png"]`).first()).toBeVisible()
    expect(referers.has('/bare.png')).toBe(false)
  })

  test('URL を貼ると包まれ、元に戻す 1 回で素の URL、書式メニューで包み直せる', async ({
    page,
  }) => {
    // Arrange
    await serveExternal(page)
    await putE2eNote(page, NOTE, NOTE.heading)
    await page.goto(`/edit/${NOTE.id}`)
    await expect(page.getByRole('button', { name: '更新', exact: true })).toBeVisible()
    await clearEditor(page)
    await page.keyboard.insertText(`${NOTE.heading}\n`)

    // Act + Assert: 貼ると包まれる
    await pasteText(page, IMAGE_URL)
    await expect(memoField(page)).toHaveValue(`${NOTE.heading}\n![](${IMAGE_URL})`)

    // 元に戻す 1 回で素の URL
    await page.keyboard.press('ControlOrMeta+z')
    await expect(memoField(page)).toHaveValue(`${NOTE.heading}\n${IMAGE_URL}`)

    // 書式メニューで包み直す
    await page.getByRole('button', { name: '書式', exact: true }).click()
    await page.getByRole('menuitem', { name: 'URL を表示' }).click()
    await expect(memoField(page)).toHaveValue(`${NOTE.heading}\n![](${IMAGE_URL})`)

    // 保存すると閲覧で画像になる
    await page.getByRole('button', { name: '更新', exact: true }).click()
    await expect(page).toHaveURL((url) => url.pathname === `/item/${NOTE.id}`)
    await expect(page.locator(`img[src="${IMAGE_URL}"]`).first()).toBeVisible()
  })
})
