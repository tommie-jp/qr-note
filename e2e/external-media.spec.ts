import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import {
  clearEditor,
  closePage,
  expect,
  expectHydrated,
  memoEditor,
  newLoggedInPage,
  test,
} from './helpers'
import { solidPng } from './imageBytes'
import { e2eNote, openSearch, putE2eNote, removeE2eNote } from './notes'
import { BASE_URL } from './env'

// 外部の画像・動画の URL を本文で表示する (docs/133-外部メディア表示計画.md)。
// 外部ホストには依存させない — 存在しないホスト名 (.invalid) を route で横取りして配る。
// 記法の付け外しの細かい規則は単体 (embedUrlFormat.test.ts) が見る
const STAMP = Date.now()
const NOTE = e2eNote(16, `external ${STAMP}`)

const HOST = 'https://media.e2e.invalid'
const IMAGE_URL = `${HOST}/photo.png`
const MISSING_URL = `${HOST}/missing.png`
const VIDEO_URL = `${HOST}/clip.webm`
// 拡張子の無い URL。中身は動画 (ブラウザに読ませて形式を決める。docs/133 §9)
const STREAM_URL = `${HOST}/stream?id=1`

// X の投稿 (§9)。実体の URL はサーバーの口 (/api/x-media) が返す — E2E では
// その口ごと横取りし、X には 1 回も問い合わせない
const X_POST_ID = '2127885502342636018'
const X_POST_URL = `https://x.com/someone/status/${X_POST_ID}/video/1`
const X_MP4_URL = 'https://video.twimg.com/ext_tw_video/1/pu/vid/720x960/clip.mp4'
const X_POSTER_URL = 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/poster.jpg'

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
    } else if (url.startsWith(VIDEO_URL) || url.startsWith(STREAM_URL)) {
      await route.fulfill({ status: 200, contentType: 'video/webm', body: CLIP })
    } else {
      await route.fulfill({ status: 404, body: 'not found' })
    }
  })
  return referers
}

// X の投稿の口と、その先の動画を横取りする。動画の要求に付いた Referer を返す
async function serveXPost(page: Page): Promise<{ referer: () => string | undefined | null }> {
  let referer: string | undefined | null = null
  await page.route(`**/api/x-media/${X_POST_ID}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { media: [{ kind: 'video', url: X_MP4_URL, poster: X_POSTER_URL }] },
        error: null,
      }),
    }),
  )
  // 一覧のサムネが出す X の縮小画像 (§10)
  await page.route('https://pbs.twimg.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  )
  await page.route('https://video.twimg.com/**', async (route) => {
    referer = route.request().headers()['referer']
    // video.twimg.com はよそのサイトの参照元が付くと 403 で断る (実物の振る舞い)
    if (referer !== undefined && !referer.startsWith('https://x.com/')) {
      await route.fulfill({ status: 403, body: '' })
      return
    }
    await route.fulfill({ status: 200, contentType: 'video/webm', body: CLIP })
  })
  return { referer: () => referer }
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

test.describe('形式が拡張子で決まらない URL (docs/133 §9)', () => {
  test.afterAll(async ({ browser }) => {
    const page = await newLoggedInPage(browser)
    await removeE2eNote(page, NOTE)
    await closePage(page)
  })

  test('X の投稿は動画として再生でき、参照元を送らない', async ({ page }) => {
    // Arrange
    await serveExternal(page)
    const x = await serveXPost(page)
    await putE2eNote(page, NOTE, [NOTE.heading, '', `![](${X_POST_URL})`].join('\n'))

    // Act
    await page.goto(`/item/${NOTE.id}`)

    // Assert
    // 窓口が最初の 1 枚を返すので、#t=0.001 は付けずに poster で出す
    const video = page.locator(`video[src="${X_MP4_URL}"]`).first()
    await expect(video).toHaveAttribute('poster', X_POSTER_URL)
    await expect(video).toBeVisible()
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0)
    expect(x.referer()).toBeUndefined()
    // 「元を開く」は mp4 ではなく投稿を指す
    await expect(page.getByRole('link', { name: '元を開く' }).first()).toHaveAttribute(
      'href',
      X_POST_URL,
    )
  })

  test('拡張子の無い URL も、中身が動画なら動画として描く', async ({ page }) => {
    // Arrange
    await serveExternal(page)
    await putE2eNote(page, NOTE, [NOTE.heading, '', `![](${STREAM_URL})`].join('\n'))

    // Act
    await page.goto(`/item/${NOTE.id}`)

    // Assert: 画像としては読めず、動画に切り替わる
    const video = page.locator(`video[src="${STREAM_URL}#t=0.001"]`).first()
    await expect(video).toBeVisible()
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0)
    await expect(page.locator(`img[src="${STREAM_URL}"]`)).toHaveCount(0)
  })
})

test.describe('一覧のサムネ (docs/133 §10)', () => {
  test.afterAll(async ({ browser }) => {
    const page = await newLoggedInPage(browser)
    await removeE2eNote(page, NOTE)
    await closePage(page)
  })

  test('外部の画像・動画・X の投稿が行のサムネに出て、押すとノートが開く', async ({ page }) => {
    // Arrange
    await serveExternal(page)
    await serveXPost(page)
    await putE2eNote(
      page,
      NOTE,
      [NOTE.heading, '', `![](${IMAGE_URL})`, `![](${VIDEO_URL})`, `![](${X_POST_URL})`].join('\n'),
    )
    await page.context().addCookies([
      { name: 'view', value: 'card', url: BASE_URL },
      { name: 'panes', value: '1', url: BASE_URL },
    ])

    // Act
    const results = await openSearch(page, NOTE.key)

    // Assert: 画像は元の URL、X は縮小版 (240px)、動画は最初のコマ
    const image = results.locator(`img[src="${IMAGE_URL}"]`).first()
    await expect(image).toBeVisible()
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(40)
    await expect(
      results.locator('img[src="https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/poster?format=jpg&name=240x240"]'),
    ).toBeVisible()
    await expect(results.locator(`video[src="${VIDEO_URL}#t=0.001"]`)).toBeAttached()

    // 押すと (ビューアではなく) ノートが開く
    await image.click()
    await expect(page).toHaveURL((url) => url.pathname === `/item/${NOTE.id}`)
  })

  test('外部の動画・X の動画のサムネを押すと、ビューアで自動再生する (§11)', async ({ page }) => {
    // Arrange
    await serveExternal(page)
    const x = await serveXPost(page)
    await putE2eNote(
      page,
      NOTE,
      [NOTE.heading, '', `![](${VIDEO_URL})`, `![](${X_POST_URL})`].join('\n'),
    )
    await page.context().addCookies([
      { name: 'view', value: 'card', url: BASE_URL },
      { name: 'panes', value: '1', url: BASE_URL },
    ])
    const results = await openSearch(page, NOTE.key)
    const players = results.getByRole('button', { name: '動画を再生' })
    // 動画の URL は最初から、X の動画は投稿を引いてから釦になる
    await expect(players).toHaveCount(2)
    const videoPlayer = players.filter({ has: page.locator(`video[src="${VIDEO_URL}#t=0.001"]`) })
    const xPlayer = players.filter({ has: page.locator('img[src*="pbs.twimg.com"]') })
    await expectHydrated(videoPlayer)
    const video = page.locator('[data-image-viewer] video')
    const currentTime = () => video.evaluate((el) => (el as HTMLVideoElement).currentTime)

    // Act
    await videoPlayer.click()

    // Assert: ノートは開かず、ビューアで押さなくても再生が進む
    await expect(video).toHaveAttribute('src', VIDEO_URL)
    await expect.poll(currentTime).toBeGreaterThan(0)
    expect(new URL(page.url()).pathname).not.toBe(`/item/${NOTE.id}`)

    // Act: 閉じて X の動画を押すと mp4 が流れる。参照元は送らない
    await page.keyboard.press('Escape')
    await expect(video).toHaveCount(0)
    await xPlayer.click()

    // Assert
    await expect(video).toHaveAttribute('src', X_MP4_URL)
    await expect.poll(currentTime).toBeGreaterThan(0)
    expect(x.referer() ?? null).toBeNull()
  })
})
