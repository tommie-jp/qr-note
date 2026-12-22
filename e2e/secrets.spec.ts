import type { Dialog, Page, Request } from '@playwright/test'
import { BASE_URL, E2E_HEADING_PREFIX, secretsDbProblem } from './env'
import {
  clearEditor,
  closeFreshLoginPage,
  expect,
  expectHydrated,
  injectFiles,
  memoEditor,
  newFreshLoginPage,
  searchBox,
  searchFor,
  test,
} from './helpers'
import { e2eNote, removeE2eNote, searchResults } from './notes'
import { attachVirtualAuthenticator } from './webauthn'

// シークレット (部分暗号化。docs/51-部分暗号化計画.md) の一連の流れ (docs/96 §4-3):
// パスキー登録 → 暗号化の設定 (復旧キー) → 解錠 (パスキー・復旧キー) →
// 編集画面から断片を書く → 閲覧画面で復号・コピー → 入れ子の画像 →
// 平文がサーバへ出ていないこと。前の段が作った物を次の段が使うので直列。
//
// **専用 DB でしか走らない。** 鍵束 (secret_keyring) は 1 行しか持てず、断片は
// 一括では消せない (docs/51 §11)。E2E_DATABASE_URL が無い・本物の
// qr を指しているときは skip する。走らせ方は e2e/README.md
// (scripts/e2eDb.sh create → 流す → drop)。**2 回目は作り直してから** — 鍵束が
// 残っていると「設定する」が 409 で断られ、前の回の仮想認証器 (閉じた時点で
// 消えている) でしか開けない鍵束だけが残る
//
// 認証器は仮想 (e2e/webauthn.ts)。1 本の CDP セッションに付けた 1 枚のページを
// beforeAll から afterAll まで使い回す — 別のページを開くと認証器が付いてこない
const STAMP = Date.now()
// 本文 1 行目は E2E の見出し (片付けが検索で引く)。2 行目にシークレットを入れる
const NOTE = e2eNote(15, `secret ${STAMP}`)
const ITEM_ID = NOTE.id
const PASSKEY_LABEL = E2E_HEADING_PREFIX

// 予定の「暗号化した内容」の欄 (docs/140)。タブから書く予定と、行から浮かせて書く予定
const EVENT_NOTE = e2eNote(18, `event ${STAMP}`)
const POPOVER_NOTE = e2eNote(19, `popover ${STAMP}`)
const EVENT_SECRET = `${E2E_HEADING_PREFIX} event ${STAMP} ないしょ`
// 内容の削除を確かめるための、同じ参照を持つ別のノート
const SHARING_NOTE = e2eNote(20, `sharing ${STAMP}`)
const DELETE_BUTTON = '削除'
const EVENT_LABEL = '予定の内容'
const EVENT_MONTH = '2026-11'
const EVENT_DAY = '2026-11-04'
const EVENT_DAY_PANE = '11月4日 (水) の予定'
const WRITE_BUTTON = '内容を暗号化'
const DECRYPT_BUTTON = '復号化'

// 断片に書く平文。**ブラウザの console に出さない** — dev はブラウザのログを
// /logs へ転送する (docs/30)。Playwright 側の失敗表示に出るぶんは手元に閉じる
const SECRET_TEXT = `${E2E_HEADING_PREFIX} secret ${STAMP} ひみつ`

// ラベル欄を空で保存したときの表示名 (lib/secret/secrets.ts の DEFAULT_SECRET_LABEL)
const DEFAULT_LABEL = 'シークレット'

// 断片の口。名前は UUID (lib/secret/secrets.ts)
const SECRET_API = '/api/secrets/'
const KEYRING_PATH = `${SECRET_API}keyring`
const SECRET_NAME = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

// 復旧キーの形 (lib/secret/keyring.ts: 32 バイト = base32 52 文字を 4 文字ずつ
// '-' で区切る = 13 組)。画面から拾うときの目印
const RECOVERY_KEY_RE = /^[0-9A-Z]{4}(?:-[0-9A-Z]{4}){12}$/

// 入れ子の画像に使う 1x1 の PNG。canvas で描き直され (lib/secret/image.ts)、
// webp として別の断片に封をされる
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

// サーバへ出た要求の控え。平文が出ていないことを最後に確かめる
interface SecretRequest {
  method: string
  path: string
  // 復号後の種別を申告するヘッダ (lib/secret/payload.ts の SECRET_MIME_HEADER)
  mime: string | null
  body: Buffer | null
}

// 形は正しいが中身の違う復旧キー。**先頭**の 1 文字を別の文字にする — 末尾の
// 文字は下位 4 ビットが詰め物なので、変えても同じ鍵に戻ることがある
function wrongRecoveryKey(key: string): string {
  return (key.startsWith('A') ? 'B' : 'A') + key.slice(1)
}

// 送信値の正本 (MemoEditor の hidden input)。記法が本文に入ったかはここで見る
function memoField(page: Page) {
  return page.locator('input[name="memo"]')
}

function secretBody(page: Page) {
  return page.getByRole('textbox', { name: /^中身/ })
}

function sealButton(page: Page) {
  return page.getByRole('button', { name: '暗号化して保存', exact: true })
}

// 通知・失敗の文言。**main の中だけ**で探す — dev では console.error の内容が
// エラーオーバーレイ (<nextjs-portal>) にも出て、同じ文字が 2 か所になる
// (fixture が隠しているが、locator の解決は隠れていても数える)
function notice(page: Page, text: string) {
  return page.getByRole('main').getByText(text, { exact: true })
}

function lockedBlock(page: Page) {
  return page.getByRole('button', { name: new RegExp(`🔒\\s*${DEFAULT_LABEL}`) })
}

// 予定のノートを口から作る (前の回の残りは先に消す)
async function createEvent(page: Page, note: typeof EVENT_NOTE): Promise<void> {
  await removeE2eNote(page, note)
  const response = await page.request.put(`/api/items/${note.id}`, {
    data: { memo: `# ${note.heading}\n\n#予定\ndate=${EVENT_DAY}\n`, base: 'new', checkpoint: false },
    headers: { Origin: BASE_URL },
  })
  expect(response.status(), '予定のノートを作る').toBe(200)
}

async function readMemo(page: Page, itemId: string): Promise<string> {
  const response = await page.request.get(`/api/items/${itemId}`)
  return ((await response.json()) as { data: { item: { memo: string } } }).data.item.memo
}

// よそ (別の端末) で題名を直す。開いている画面の版は古くなる
async function renameElsewhere(page: Page, itemId: string, title: string): Promise<void> {
  const response = await page.request.get(`/api/items/${itemId}`)
  const { item } = ((await response.json()) as { data: { item: { memo: string; updatedAt: string } } }).data
  const saved = await page.request.put(`/api/items/${itemId}`, {
    data: {
      memo: item.memo.replace(/^# .*$/m, `# ${title}`),
      base: String(Date.parse(item.updatedAt)),
      checkpoint: false,
    },
    headers: { Origin: BASE_URL },
  })
  expect(saved.status(), '別の端末の直し').toBe(200)
}

// 本文が参照している内容の名前
function secretNameIn(memo: string): string {
  const match = new RegExp(`${SECRET_API}(${SECRET_NAME})`).exec(memo)
  if (match === null) {
    throw new Error('本文に参照が無い')
  }
  return match[1]
}

async function secretStatus(page: Page, name: string): Promise<number> {
  return (await page.request.get(`${SECRET_API}${name}`)).status()
}

// 確認と知らせの窓をすべて「OK」で受けて、文面を集める。返す関数で受けるのをやめる
function acceptDialogs(page: Page): { messages: string[]; stop: () => void } {
  const messages: string[] = []
  const accept = (dialog: Dialog) => {
    messages.push(dialog.message())
    void dialog.accept()
  }
  page.on('dialog', accept)
  return { messages, stop: () => page.off('dialog', accept) }
}

const EVENT_MEMO_TAIL = new RegExp(`!\\[${EVENT_LABEL}\\]\\(${SECRET_API}${SECRET_NAME}\\)\\n$`)

test.describe.configure({ mode: 'serial' })

test.describe('シークレット (専用 DB + 仮想認証器)', () => {
  const problem = secretsDbProblem()
  test.skip(problem !== null, problem ?? '')

  let sharedPage: Page | undefined
  // 初回設定のときに画面から控える。**console に出さない**
  let recoveryKey = ''
  const secretRequests: SecretRequest[] = []
  // 宛先を問わず、本文を持つ要求すべて (ノートの保存も含む)
  const allBodies: Buffer[] = []

  function record(request: Request): void {
    const body = request.postDataBuffer()
    if (body !== null) {
      allBodies.push(body)
    }
    const { pathname } = new URL(request.url())
    if (pathname.startsWith(SECRET_API)) {
      secretRequests.push({
        method: request.method(),
        path: pathname,
        mime: request.headers()['x-secret-mime'] ?? null,
        body,
      })
    }
  }

  test.beforeAll(async ({ browser }) => {
    // パスキーの登録と鍵束の設定は「ログインから 10 分以内」が要る (helpers の注)
    const page = await newFreshLoginPage(browser)
    sharedPage = page
    // コピーの確認にクリップボードを読む
    await page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE_URL })
    page.on('request', record)
    await attachVirtualAuthenticator(page)
    // 前の回が途中で落ちて残した同じ id を消しておく (無ければ何もしない)
    await removeE2eNote(page, NOTE)
  })

  test.afterAll(async () => {
    if (sharedPage === undefined) {
      return
    }
    await removeE2eNote(sharedPage, NOTE)
    await removeE2eNote(sharedPage, EVENT_NOTE)
    await removeE2eNote(sharedPage, POPOVER_NOTE)
    await removeE2eNote(sharedPage, SHARING_NOTE)
    await closeFreshLoginPage(sharedPage)
  })

  // 以下のテストは beforeAll が用意したページを使う (page フィクスチャは使わない)
  function shared(): Page {
    if (sharedPage === undefined) {
      throw new Error('beforeAll がページを用意していない')
    }
    return sharedPage
  }

  test('専用 DB は鍵束もパスキーも空から始まる', async () => {
    // Arrange / Act
    const page = shared()
    await page.goto('/settings/passkeys')

    // Assert: 本物の DB ならパスキーが並ぶ。鍵束が残っていたら作り直してもらう
    await expect(
      page.getByText('まだ登録されていません。'),
      '専用 DB にパスキーが残っている。scripts/e2eDb.sh drop && scripts/e2eDb.sh create で作り直す',
    ).toBeVisible()
    await page.goto('/settings/secrets')
    await expect(
      page.getByText('まだ設定していません。'),
      '鍵束が既にある (2 回目以降は作り直してから)。scripts/e2eDb.sh drop && scripts/e2eDb.sh create',
    ).toBeVisible()
  })

  test('仮想認証器でパスキーを登録できる', async () => {
    // Arrange
    const page = shared()
    await page.goto('/settings/passkeys')
    const name = page.getByRole('textbox', { name: /^名前/ })
    const register = page.getByRole('button', { name: 'この端末を登録', exact: true })
    await expectHydrated(register)

    // Act
    await name.fill(PASSKEY_LABEL)
    await register.click()

    // Assert: 一覧 (Server Component) が描き直されて並ぶ (登録日と「未使用」を伴う)
    const row = page.getByRole('listitem').filter({ hasText: PASSKEY_LABEL })
    await expect(row).toBeVisible()
    await expect(row).toContainText('未使用')
  })

  test('暗号化を設定すると復旧キーが出て、解錠中になる', async () => {
    // Arrange: 「設定する」は鍵束を読み終えるまで disabled (= ハイドレート待ちも兼ねる)
    const page = shared()
    await page.goto('/settings/secrets')
    const setup = page.getByRole('button', { name: '設定する', exact: true })
    await expect(setup).toBeEnabled()

    // Act: マスターキーを作り、パスキー (PRF) で包んで保存 → 復旧キーを表示
    await setup.click()

    // Assert
    const shown = page.getByText(RECOVERY_KEY_RE)
    await expect(shown).toBeVisible()
    recoveryKey = (await shown.innerText()).trim()
    expect(RECOVERY_KEY_RE.test(recoveryKey)).toBe(true)
    await page.getByRole('button', { name: '控えたので閉じる', exact: true }).click()
    await expect(shown).toHaveCount(0)
    await expect(page.getByText(/いまは解錠中です/)).toBeVisible()
    await expect(
      page.getByRole('listitem').filter({ hasText: PASSKEY_LABEL }),
    ).toContainText('解錠に使えます')
  })

  test('再読込で施錠され、パスキーで解錠できる', async () => {
    // Arrange: 鍵はタブのメモリだけ (lib/secret/session.ts)。再読込で消える
    const page = shared()
    await page.reload()
    await expect(page.getByText(/いまは施錠中です/)).toBeVisible()

    // Act
    await page.getByRole('button', { name: 'パスキーで解錠', exact: true }).click()

    // Assert
    await expect(notice(page, '解錠しました')).toBeVisible()
    await expect(page.getByText(/いまは解錠中です/)).toBeVisible()
  })

  test('復旧キーで解錠できる (違うキーは断られる)。施錠するとまた施錠中になる', async () => {
    // Arrange
    const page = shared()
    await page.reload()
    await expect(page.getByText(/いまは施錠中です/)).toBeVisible()
    const input = page.getByRole('textbox', { name: /^復旧キーで解錠/ })
    const unlock = page.getByRole('button', { name: '復旧キーで解錠', exact: true })

    // Act / Assert: 形は正しいが違うキー → 検証値と噛み合わず断られる
    await input.fill(wrongRecoveryKey(recoveryKey))
    await unlock.click()
    await expect(notice(page, '復旧キーが違います')).toBeVisible()
    await expect(page.getByText(/いまは施錠中です/)).toBeVisible()

    // Act / Assert: 控えたキー → 解錠
    await input.fill(recoveryKey)
    await unlock.click()
    await expect(notice(page, '復旧キーで解錠しました')).toBeVisible()
    await expect(page.getByText(/いまは解錠中です/)).toBeVisible()

    // Act / Assert: 施錠
    await page.getByRole('button', { name: '施錠する', exact: true }).click()
    await expect(notice(page, '施錠しました')).toBeVisible()
    await expect(page.getByText(/いまは施錠中です/)).toBeVisible()
  })

  test('編集画面の「秘密」で書いた本文は、記法だけが本文に入る', async () => {
    // Arrange: 未登録の id の編集画面。「更新」は portal で、見えればハイドレート済み
    const page = shared()
    await page.goto(`/edit/${ITEM_ID}`)
    const save = page.getByRole('button', { name: '更新', exact: true })
    await expect(save).toBeVisible()
    await clearEditor(page)
    // 見出しの行を打ち、次の行へカーソルを置く (シークレットはカーソルの位置に入る)
    await memoEditor(page).pressSequentially(NOTE.heading, { delay: 10 })
    await page.keyboard.press('Enter')

    // Act: ダイアログに書いて封をする。goto で鍵は消えているので、保存の前に
    // パスキー (PRF) での解錠が挟まる — 仮想認証器が黙って応える
    await page.getByRole('button', { name: '秘密', exact: true }).click()
    await expect(page.getByText('シークレットを挿入')).toBeVisible()
    await secretBody(page).fill(SECRET_TEXT)
    await sealButton(page).click()

    // Assert: 本文に入るのは記法だけ (見出しの行の下)
    await expect(secretBody(page)).toHaveCount(0)
    await expect(memoField(page)).toHaveValue(
      new RegExp(
        `^${NOTE.heading}\\n+!\\[${DEFAULT_LABEL}\\]\\(${SECRET_API}${SECRET_NAME}\\)\\n*$`,
      ),
    )
    await expect(memoEditor(page)).not.toContainText(SECRET_TEXT)

    // Act: ノートを保存
    await save.click()

    // Assert: 閲覧画面。平文はどこにも描かれていない
    await expect(page).toHaveURL((url) => url.pathname === `/item/${ITEM_ID}`)
    await expect(lockedBlock(page)).toBeVisible()
    await expect(page.getByText(SECRET_TEXT)).toHaveCount(0)
  })

  test('閲覧画面で 🔒 を押すと復号され、コピーでき、隠す・再読込で消える', async () => {
    // Arrange
    const page = shared()
    const locked = lockedBlock(page)
    await expectHydrated(locked)
    const revealed = page.getByText(SECRET_TEXT)

    // Act: 開く
    await locked.click()

    // Assert
    await expect(revealed).toBeVisible()
    await expect(page.getByText(new RegExp(`🔓\\s*${DEFAULT_LABEL}`))).toBeVisible()

    // Act: コピー (60 秒で消える旨が表示に出る。docs/51 §9)
    await page.getByRole('button', { name: 'コピー', exact: true }).click()

    // Assert
    await expect(page.getByRole('button', { name: /^コピーしました/ })).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(SECRET_TEXT)

    // Act: 隠す
    await page.getByRole('button', { name: '隠す', exact: true }).click()

    // Assert
    await expect(revealed).toHaveCount(0)
    await expect(locked).toBeVisible()

    // Act: 再読込 = 鍵が消える。開き直すにはパスキーがまた要る
    await page.reload()
    await expect(locked).toBeVisible()
    await expect(revealed).toHaveCount(0)
    await expectHydrated(locked)
    await locked.click()

    // Assert
    await expect(revealed).toBeVisible()
  })

  test('閲覧画面の「編集」から画像を足すと、入れ子の断片が Blob URL で出る', async () => {
    // Arrange: 展開中の「編集」(docs/52 §2)。復号した本文がダイアログに入る
    const page = shared()
    await page.getByRole('button', { name: '編集', exact: true }).click()
    await expect(page.getByText('シークレットを編集')).toBeVisible()
    const body = secretBody(page)
    await expect(body).toHaveValue(SECRET_TEXT)
    await expect(body).toBeEnabled()

    // Act: 画像を入れる (file input へ直接。chooser を待つ形と混ぜない)。
    // 描き直し → 別の断片として封 → 参照だけが本文に入る
    await injectFiles(page.locator('input[type="file"][accept="image/*"]'), [
      { name: 'dot.png', mimeType: 'image/png', buffer: TINY_PNG },
    ])

    // Assert
    await expect(body).toHaveValue(
      new RegExp(`!\\[画像\\]\\(${SECRET_API}${SECRET_NAME}\\)`),
    )

    // Act: 同名で上書き保存 → ダイアログが閉じ、開き直される
    await sealButton(page).click()

    // Assert: 入れ子の画像は復号済みの Blob URL で描かれる
    await expect(body).toHaveCount(0)
    const image = page.locator('img[src^="blob:"]')
    await expect(image).toHaveCount(1)
    await expect(image).toHaveAttribute('alt', '画像')
    await expect(page.getByText(SECRET_TEXT)).toBeVisible()

    // Act / Assert: 隠すと Blob URL も引っ込む
    await page.getByRole('button', { name: '隠す', exact: true }).click()
    await expect(image).toHaveCount(0)
  })

  test('検索のトグルを入れると断片の中身から探せ、平文は端末にも出ない', async () => {
    // Arrange: 検索画面。断片の中にしか無い語で探す (本文には記法とラベルしか無い)
    const page = shared()
    const query = `ひみつ ${STAMP}`
    const toggleOn = page.getByRole('button', { name: 'シークレット内も検索', exact: true })
    const toggleOff = page.getByRole('button', {
      name: 'シークレット内の検索をやめる',
      exact: true,
    })
    const hits = page.getByRole('region', { name: 'シークレット内の一致' })
    await page.goto('/')
    await searchFor(page, query)

    // Assert: トグルが切れている間は節が無い
    await expect(toggleOn).toBeVisible()
    await expect(hits).toHaveCount(0)

    // Act: 入れる。goto で鍵は消えているので解錠が挟まる (仮想認証器が応える)
    await toggleOn.click()

    // Assert: 断片の中の語で、そのノートが**通常の一覧の行として**先頭に出る
    // (docs/131)。黄色い枠は件数だけで、行は一覧の側。印はラベルだけ
    await expect(toggleOff).toBeVisible()
    await expect(hits).toContainText('シークレット内の一致 1 件')
    await expect(hits.locator('a')).toHaveCount(0)
    const row = searchResults(page).locator('li', {
      has: page.locator(`a[href^="/item/${ITEM_ID}?"]`),
    })
    await expect(row).toBeVisible()
    await expect(row).toContainText(NOTE.heading)
    await expect(row).toContainText(`🔒シークレット内の一致:${DEFAULT_LABEL}`)
    // 通常の検索は 0 件だが、行があるので 0 件の案内は出さない
    await expect(page.getByText('該当する部品がありません')).toHaveCount(0)
    await expect(page.getByText(SECRET_TEXT)).toHaveCount(0)

    // Act: 入れたまま、断片の中の別の語で探し直す。ここからの要求を控える
    const afterOn: string[] = []
    const recordPath = (request: Request) => {
      afterOn.push(new URL(request.url()).pathname)
    }
    page.on('request', recordPath)
    // 通常の検索の応答まで待つ。行が出た後に飛ぶ要求 (先読み・画像) を取りこぼさない
    const searched = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/items' &&
        new URL(response.url()).searchParams.get('q') === 'ひみつ',
    )
    await searchFor(page, 'ひみつ')
    await searched
    await expect(row).toBeVisible()
    await expect(hits).toContainText('シークレット内の一致 1 件')
    await page.waitForLoadState('networkidle')
    page.off('request', recordPath)

    // Assert: 一致したノートを指す要求は 1 本も出ない (docs/131 §2)。行の材料も
    // 画像も入れたときに取ってあり、行は先読みしない。出るのは通常の検索だけ
    expect(afterOn.filter((path) => path.startsWith('/item/'))).toEqual([])
    expect(afterOn.filter((path) => path.startsWith('/api/secret'))).toEqual([])
    expect(afterOn.filter((path) => path.startsWith('/api/images/'))).toEqual([])
    expect(afterOn.filter((path) => path.startsWith('/api/circuits/'))).toEqual([])
    expect(afterOn.some((path) => path === '/api/items')).toBe(true)

    // Assert: 端末の控え (IndexedDB) にあるのは暗号文だけ
    const cached = await page.evaluate(
      () =>
        new Promise<number[][]>((resolve, reject) => {
          const open = indexedDB.open('qr-search-offline')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const get = open.result
              .transaction('secretTexts', 'readonly')
              .objectStore('secretTexts')
              .get('all')
            get.onerror = () => reject(get.error)
            get.onsuccess = () => {
              const rows = [...(get.result as Map<string, { data: Uint8Array }>).values()]
              open.result.close()
              resolve(rows.map((row) => Array.from(row.data)))
            }
          }
        }),
    )
    expect(cached.length).toBeGreaterThan(0)
    for (const bytes of cached) {
      expect(Buffer.from(bytes).includes(Buffer.from('ひみつ', 'utf8'))).toBe(false)
    }

    // Act: 一致の行を押してノートを開き、戻る
    await row.locator(`a[href^="/item/${ITEM_ID}?"]`).click()
    await expect(page).toHaveURL(
      (url) => url.pathname === `/item/${ITEM_ID}` && url.searchParams.get('q') === 'ひみつ',
    )
    await page.goBack()

    // Assert: 検索語は消えず、一致の行もそのまま (押しても検索が全件へ戻らない)
    await expect(page).toHaveURL((url) => url.searchParams.get('q') === 'ひみつ')
    await expect(searchBox(page)).toHaveValue('ひみつ')
    await expect(row).toBeVisible()

    // Act / Assert: 切ると節も行も消える
    await toggleOff.click()
    await expect(hits).toHaveCount(0)
    await expect(row).toHaveCount(0)
    await expect(toggleOn).toBeVisible()

    // Act: 入れ直してから再読み込み
    await toggleOn.click()
    await expect(hits).toContainText('シークレット内の一致 1 件')
    await page.reload()

    // Assert: 状態は持ち越さない (開いただけで解錠を求めない)
    await expect(toggleOn).toBeVisible()
    await expect(hits).toHaveCount(0)
  })

  test('サーバへ届くのは暗号文だけ (平文も復旧キーも出ない)', async () => {
    // Arrange: ここまでの要求の控え
    const puts = secretRequests.filter(
      (request) => request.method === 'PUT' && request.path !== KEYRING_PATH,
    )
    const keyringWrites = secretRequests.filter(
      (request) => request.path === KEYRING_PATH && request.method !== 'GET',
    )

    // Assert: 断片の保存は 3 回 (本文・画像・本文の上書き)。どれも種別ヘッダ付きで、
    // 本文 (暗号文) を伴う
    expect(puts).toHaveLength(3)
    for (const put of puts) {
      expect(put.path).toMatch(new RegExp(`^${SECRET_API}${SECRET_NAME}$`))
      expect(put.mime).not.toBeNull()
      expect(put.body).not.toBeNull()
      expect(put.body?.byteLength ?? 0).toBeGreaterThan(0)
    }
    expect(puts.map((put) => put.mime)).toEqual([
      'text/markdown',
      expect.stringMatching(/^image\//),
      'text/markdown',
    ])
    // 鍵束には初回設定 (POST) だけが書かれた
    expect(keyringWrites.map((request) => request.method)).toEqual(['POST'])

    // Assert: 平文も復旧キーも、どの要求の本文にも出ていない
    // (ノートの保存 = 本文の送信も含む。docs/51 §8 の「平文は memo を経由しない」)
    const plaintext = Buffer.from(SECRET_TEXT, 'utf8')
    const bareKey = recoveryKey.replace(/-/g, '')
    expect(allBodies.length).toBeGreaterThan(0)
    for (const body of allBodies) {
      expect(body.includes(plaintext)).toBe(false)
      expect(body.includes(recoveryKey)).toBe(false)
      expect(body.includes(bareKey)).toBe(false)
    }
  })

  test('予定の「予定」タブから内容を書くと、本文には記法だけが入り、開くと読める', async () => {
    // Arrange
    const page = shared()
    await createEvent(page, EVENT_NOTE)
    await page.goto(`/item/${EVENT_NOTE.id}?tab=event`)
    const section = page.getByRole('region', { name: '暗号化した内容' })
    const write = page
      .getByRole('form', { name: '予定' })
      .getByRole('button', { name: WRITE_BUTTON, exact: true })
    await expectHydrated(write)
    const form = page.getByRole('form', { name: '予定' })
    const renamed = `${EVENT_NOTE.key} 直した`
    await renameElsewhere(page, EVENT_NOTE.id, renamed)

    // Act
    await write.click()
    await expect(page.getByText('シークレットを挿入')).toBeVisible()
    await secretBody(page).fill(EVENT_SECRET)
    await sealButton(page).click()

    // Assert: 釦が「復号化」に替わり、中身は出さず、本文の末尾は記法だけ
    const decrypt = form.getByRole('button', { name: DECRYPT_BUTTON, exact: true })
    await expect(decrypt).toBeVisible()
    await expect(write).toHaveCount(0)
    await expect(section).toHaveCount(0)
    const memo = await readMemo(page, EVENT_NOTE.id)
    expect(memo).toMatch(EVENT_MEMO_TAIL)
    expect(memo).not.toContain(EVENT_SECRET)

    // Act / Assert: 読み込み直して施錠した状態からも、「復号化」で読める。「隠す」で消える
    await page.reload()
    await expectHydrated(decrypt)
    await decrypt.click()
    await expect(section.getByText(EVENT_SECRET)).toBeVisible()
    await form.getByRole('button', { name: '隠す', exact: true }).click()
    await expect(section).toHaveCount(0)
    await decrypt.click()
    await expect(section.getByText(EVENT_SECRET)).toBeVisible()
    await section.getByRole('button', { name: '隠す', exact: true }).click()
    await expect(section).toHaveCount(0)

    // Act / Assert: よそで直した題名は欄に入り、次の「保存」で戻らない
    await expect(form.getByLabel('題名')).toHaveValue(renamed)
    await form.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.getByText('保存しました')).toBeVisible()
    const saved = await readMemo(page, EVENT_NOTE.id)
    expect(saved).toContain(`# ${renamed}\n`)
    expect(saved).toContain(`](${SECRET_API}`)
  })

  test('行から浮かせたフォームでも書ける (入力欄を押しても Esc でもフォームは閉じない)', async () => {
    // Arrange: 2 ペインで日を選び、予定の行からフォームを浮かせる
    const page = shared()
    await createEvent(page, POPOVER_NOTE)
    await page.context().addCookies([{ name: 'panes', value: '2', url: BASE_URL }])
    await page.goto(`/?q=${encodeURIComponent('#予定')}&cal=${EVENT_MONTH}`)
    const cell = page.locator(`[data-day="${EVENT_DAY}"]`)
    await expectHydrated(cell)
    await cell.click()
    const row = page
      .getByRole('region', { name: EVENT_DAY_PANE })
      .locator('button[aria-haspopup="dialog"]', { hasText: POPOVER_NOTE.key })
    // 題名の文字を押すとその場の名前の編集になるので、鍵盤で行を押す
    await row.press('Enter')
    const popover = page.getByRole('dialog', { name: '予定を直す' })
    const write = popover.getByRole('button', { name: WRITE_BUTTON, exact: true })
    await expect(write).toBeVisible()

    // Act / Assert: Esc は入力欄だけを閉じる
    await write.click()
    await expect(page.getByText('シークレットを挿入')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(secretBody(page)).toHaveCount(0)
    await expect(popover).toBeVisible()

    // Act: 入力欄の中を実際に押して打つ (外を押した扱いになるとフォームごと消える)
    await write.click()
    await secretBody(page).click()
    await page.keyboard.type(EVENT_SECRET)
    await expect(popover).toBeVisible()
    await sealButton(page).click()

    // Assert
    await expect(secretBody(page)).toHaveCount(0)
    const decrypt = popover.getByRole('button', { name: DECRYPT_BUTTON, exact: true })
    await expect(decrypt).toBeVisible()
    expect(await readMemo(page, POPOVER_NOTE.id)).toMatch(EVENT_MEMO_TAIL)
    await decrypt.click()
    await expect(popover.getByText(EVENT_SECRET)).toBeVisible()
    // 編集中にフォームが置き直されても (送り・キーボードの開閉)、打った文は戻らない
    await popover.getByRole('button', { name: '編集', exact: true }).click()
    await expect(secretBody(page)).toHaveValue(EVENT_SECRET)
    await secretBody(page).press('End')
    await page.keyboard.type(' 打ち足し')
    await page.evaluate(() => window.dispatchEvent(new Event('resize')))
    // 読み直しが走るなら、この間に打った文が消える
    await page.waitForTimeout(500)
    await expect(secretBody(page)).toHaveValue(`${EVENT_SECRET} 打ち足し`)
    await page.keyboard.press('Escape')

    // 電話の背の低い画面でも、枠は画面に収まり、中を送って読める
    await page.setViewportSize({ width: 390, height: 420 })
    await expect
      .poll(async () => popover.evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight))
      .toBe(true)
    await popover.evaluate((el) => el.scrollTo({ top: el.scrollHeight }))
    await page.waitForTimeout(300)
    expect(await popover.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await expect(popover.getByText(EVENT_SECRET)).toBeInViewport()
    // 低い画面で出し直すと、手で送らなくても中身が見える所まで送られる
    await popover.evaluate((el) => el.scrollTo({ top: 0 }))
    await popover.getByRole('button', { name: '隠す', exact: true }).first().click()
    await expect(popover.getByText(EVENT_SECRET)).toHaveCount(0)
    await decrypt.click()
    await expect(popover.getByText(EVENT_SECRET)).toBeInViewport()
    await page.setViewportSize({ width: 1280, height: 720 })
    // 予定の内容の平文は、どの要求の本文にも出ていない
    const plaintext = Buffer.from(EVENT_SECRET, 'utf8')
    for (const body of allBodies) {
      expect(body.includes(plaintext)).toBe(false)
    }
  })

  test('「削除」は本文の参照を抜く。他のノートが使う内容は残し、使わなくなれば消す', async () => {
    // Arrange: 同じ参照を持つノートをもう 1 件作る (中に画像が入った内容)
    const page = shared()
    await page.setViewportSize({ width: 1280, height: 720 })
    const name = secretNameIn(await readMemo(page, ITEM_ID))
    await removeE2eNote(page, SHARING_NOTE)
    const put = await page.request.put(`/api/items/${SHARING_NOTE.id}`, {
      data: {
        memo: `# ${SHARING_NOTE.heading}\n\n![${DEFAULT_LABEL}](${SECRET_API}${name})\n`,
        base: 'new',
        checkpoint: false,
      },
      headers: { Origin: BASE_URL },
    })
    expect(put.status(), '参照を持つノートを作る').toBe(200)
    await page.goto(`/item/${ITEM_ID}`)
    const locked = lockedBlock(page)
    await expectHydrated(locked)
    await locked.click()
    const image = page.locator('img[src^="blob:"]')
    await expect(image).toHaveCount(1)
    const remove = page.getByRole('button', { name: DELETE_BUTTON, exact: true })

    // Act / Assert: 確認を断れば何も変わらない
    page.once('dialog', (dialog) => void dialog.dismiss())
    await remove.click()
    await expect(image).toHaveCount(1)
    expect(await readMemo(page, ITEM_ID)).toContain(name)

    // Act: 削除する
    let dialogs = acceptDialogs(page)
    await remove.click()

    // Assert: このノートからは外れ、他のノートが使うので暗号文は残る
    await expect(image).toHaveCount(0)
    await expect(locked).toHaveCount(0)
    expect(await readMemo(page, ITEM_ID)).not.toContain(name)
    await expect.poll(() => dialogs.messages.length).toBe(2)
    expect(dialogs.messages[0]).toContain('中の画像・音声・動画も削除します')
    expect(dialogs.messages[1]).toContain('ほかのノートや内容でも使っている')
    expect(await secretStatus(page, name)).toBe(200)
    dialogs.stop()

    // Act: 最後の参照から削除する
    await page.goto(`/item/${SHARING_NOTE.id}`)
    await expectHydrated(locked)
    await locked.click()
    await expect(image).toHaveCount(1)
    const deletion = page.waitForResponse(
      (response) => response.request().method() === 'DELETE' && response.url().includes(name),
    )
    dialogs = acceptDialogs(page)
    await remove.click()
    const { data } = (await (await deletion).json()) as { data: { deleted: string[] } }

    // Assert: 本体も中の画像も消える
    await expect(image).toHaveCount(0)
    await expect(locked).toHaveCount(0)
    expect(data.deleted).toHaveLength(2)
    for (const deleted of data.deleted) {
      expect(await secretStatus(page, deleted)).toBe(404)
    }
    dialogs.stop()
  })

  // 下の内容の枠が、消した内容の部品 (復号した中身) を引き継がないこと
  test('2 つある内容の上を削除しても、下は開いた形にならない', async () => {
    // Arrange: 予定の 2 件が持つ内容を、1 つのノートに並べる
    const page = shared()
    const first = secretNameIn(await readMemo(page, EVENT_NOTE.id))
    const second = secretNameIn(await readMemo(page, POPOVER_NOTE.id))
    await removeE2eNote(page, SHARING_NOTE)
    const put = await page.request.put(`/api/items/${SHARING_NOTE.id}`, {
      data: {
        memo: `# ${SHARING_NOTE.heading}\n\n![一つ目](${SECRET_API}${first})\n\n![二つ目](${SECRET_API}${second})\n`,
        base: 'new',
        checkpoint: false,
      },
      headers: { Origin: BASE_URL },
    })
    expect(put.status(), '内容を 2 つ持つノートを作る').toBe(200)
    await page.goto(`/item/${SHARING_NOTE.id}`)
    const upper = page.getByRole('button', { name: /🔒\s*一つ目/ })
    await expectHydrated(upper)
    await upper.click()
    await expect(page.getByText(EVENT_SECRET)).toBeVisible()

    // Act
    const dialogs = acceptDialogs(page)
    await page.getByRole('button', { name: DELETE_BUTTON, exact: true }).click()

    // Assert: 下は閉じたまま
    await expect(upper).toHaveCount(0)
    await expect(page.getByRole('button', { name: /🔒\s*二つ目/ })).toBeVisible()
    await expect(page.getByText(EVENT_SECRET)).toHaveCount(0)
    await expect(page.getByText(/🔓/)).toHaveCount(0)
    dialogs.stop()
  })

  test('予定の内容も「削除」で消え、ボタンは「内容を暗号化」に戻る', async () => {
    // Arrange
    const page = shared()
    const name = secretNameIn(await readMemo(page, EVENT_NOTE.id))
    await page.goto(`/item/${EVENT_NOTE.id}?tab=event`)
    const form = page.getByRole('form', { name: '予定' })
    const section = page.getByRole('region', { name: '暗号化した内容' })
    const decrypt = form.getByRole('button', { name: DECRYPT_BUTTON, exact: true })
    await expectHydrated(decrypt)
    await decrypt.click()
    await expect(section.getByText(EVENT_SECRET)).toBeVisible()

    // Act
    const dialogs = acceptDialogs(page)
    await section.getByRole('button', { name: DELETE_BUTTON, exact: true }).click()

    // Assert
    await expect(section).toHaveCount(0)
    await expect(form.getByRole('button', { name: WRITE_BUTTON, exact: true })).toBeEnabled()
    expect(await readMemo(page, EVENT_NOTE.id)).not.toContain(SECRET_API)
    expect(await secretStatus(page, name)).toBe(404)
    dialogs.stop()
  })
})
