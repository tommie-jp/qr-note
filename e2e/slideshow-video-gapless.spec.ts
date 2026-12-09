import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { BrowserContext, Page } from '@playwright/test'
import { BASE_URL } from './env'
import { closePage, expect, expectHydrated, newLoggedInPage, test } from './helpers'
import { solidPng } from './imageBytes'
import { e2eNote, openSearch, putE2eNote, removeE2eNote, searchResults } from './notes'

// スライドショーで動画が続くときに間を空けない (docs/117 §8-11)。
// - 1 本目を流している間に、2 本目の本体を裏の要素で取りに行く
// - 1 本目が終わってから 2 本目が流れ始めるまでが短い (余韻の 0.8 秒を入れない)
//
// 動画の実体は route で配る (1.5 秒の webm を .mkv の名前で 2 本)
const NOTE = e2eNote(17, `slideshow gapless ${Date.now()}`)
const IMAGES_PATH = '/api/images'
const CLIP_A = '00000000-0000-4000-8000-0000000000c1.mkv'
const CLIP_B = '00000000-0000-4000-8000-0000000000c2.mkv'
const BODY = [NOTE.heading, `![](${IMAGES_PATH}/${CLIP_A})`, `![](${IMAGES_PATH}/${CLIP_B})`, ''].join(
  '\n',
)
const SLIDESHOW_INTERVAL_KEY = 'qr-search:slideshow-interval'
// 終わりから次の再生開始までの上限 (ms)。余韻 (800ms) が残っていれば超える
const MAX_GAP_MS = 500

interface MediaEvent {
  type: string
  src: string
  at: number
}

// 動画の本体の要求を受けた時刻 (poster の ?thumb は数えない)
async function serveClips(context: BrowserContext): Promise<Map<string, number>> {
  const clip = readFileSync(path.join(__dirname, 'fixtures', 'slideshow-clip.webm'))
  const poster = solidPng(160, 120, [40, 160, 40])
  const requestedAt = new Map<string, number>()
  for (const name of [CLIP_A, CLIP_B]) {
    await context.route(
      (url) => url.pathname === `${IMAGES_PATH}/${name}`,
      async (route) => {
        if (new URL(route.request().url()).searchParams.has('thumb')) {
          await route.fulfill({ contentType: 'image/png', body: poster })
          return
        }
        if (!requestedAt.has(name)) {
          requestedAt.set(name, Date.now())
        }
        await route.fulfill({ contentType: 'video/webm', body: clip })
      },
    )
  }
  return requestedAt
}

function mediaEvents(page: Page): Promise<MediaEvent[]> {
  return page.evaluate(() => (window as unknown as { __media: MediaEvent[] }).__media)
}

test.describe('スライドショーの動画の連続', () => {
  test.beforeEach(async ({ browser, page }) => {
    await page.addInitScript((key) => {
      window.localStorage.setItem(key, '10')
      // 再生の始まりと終わりを時刻つきで控える (媒体のイベントは泡立たないので
      // 捕獲で拾う。裏の要素は DOM の外なので、表に出てからの分だけが入る)
      const log: MediaEvent[] = []
      ;(window as unknown as { __media: MediaEvent[] }).__media = log
      for (const type of ['playing', 'ended']) {
        document.addEventListener(
          type,
          (event) => {
            const el = event.target as HTMLVideoElement
            log.push({ type, src: el.getAttribute('src') ?? '', at: Date.now() })
          },
          true,
        )
      }
    }, SLIDESHOW_INTERVAL_KEY)
    const setup = await newLoggedInPage(browser)
    await putE2eNote(setup, NOTE, BODY)
    await closePage(setup)
  })

  test.afterEach(async ({ browser }) => {
    const page = await newLoggedInPage(browser)
    await removeE2eNote(page, NOTE)
    await closePage(page)
  })

  test('1 本目の再生中に 2 本目を読み始め、終わったら間を空けずに流す', async ({ page }) => {
    // Arrange: 1 ペインの画像表示で、1 本目の動画を覆いで開く
    const requestedAt = await serveClips(page.context())
    await page.context().addCookies([
      { name: 'view', value: 'image', url: BASE_URL },
      { name: 'panes', value: '1', url: BASE_URL },
    ])
    await openSearch(page, NOTE.key)
    const firstTile = searchResults(page).getByRole('button', { name: '動画を再生' }).first()
    await expect(firstTile).toBeVisible()
    await expectHydrated(firstTile)
    await firstTile.click()
    const viewer = page.locator('[data-image-viewer]')
    await expect(viewer.locator('video')).toHaveAttribute('src', `${IMAGES_PATH}/${CLIP_A}`)

    // Act: その動画からスライドショーを始める
    await viewer.getByRole('button', { name: 'スライドショー', exact: true }).click()

    // Assert: 2 本目が流れ始める
    await expect
      .poll(async () =>
        (await mediaEvents(page)).some(
          (e) => e.type === 'playing' && e.src.endsWith(CLIP_B),
        ),
      { timeout: 10_000 })
      .toBe(true)
    const events = await mediaEvents(page)
    const endedA = events.find((e) => e.type === 'ended' && e.src.endsWith(CLIP_A))
    const playingB = events.find((e) => e.type === 'playing' && e.src.endsWith(CLIP_B))
    expect(endedA).toBeDefined()
    expect(playingB).toBeDefined()
    // 2 本目は 1 本目が終わる前に取りに行っている (裏で読んでいた)
    expect(requestedAt.get(CLIP_B)).toBeLessThan(endedA!.at)
    // 終わりから次の再生開始までが短い
    expect(playingB!.at - endedA!.at).toBeLessThan(MAX_GAP_MS)
  })
})
