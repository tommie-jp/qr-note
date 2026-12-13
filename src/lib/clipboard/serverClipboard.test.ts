import { describe, expect, test, vi } from 'vitest'
import {
  attachThumbToServer,
  clearServerSlot,
  createSlotBytesLoader,
  fetchServerSlot,
  receiveFromServer,
  sendClipboardToServer,
  sendFileToServer,
  serverClipboardErrorMessage,
  SERVER_CLIPBOARD_DATA_URL,
  type ServerClipboardDeps,
} from './serverClipboard'

const META_TEXT = { kind: 'text', bytes: 3, updatedAt: '2026-10-25T12:00:00.000Z', text: 'abc' }
const META_IMAGE = {
  kind: 'image',
  bytes: 8,
  updatedAt: '2026-10-25T12:00:00.000Z',
  mime: 'image/png',
}

const envelope = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ success: true, data, error: null }), { status })
const failure = (error: string, status: number) =>
  new Response(JSON.stringify({ success: false, data: null, error }), { status })

function entry(parts: Record<string, Blob>) {
  return { types: Object.keys(parts), getType: async (type: string) => parts[type] as Blob }
}

function deps(overrides: Partial<ServerClipboardDeps> = {}) {
  const fetchFn = vi.fn(async () => envelope({ slot: META_TEXT }))
  const base: ServerClipboardDeps = {
    clipboard: {
      read: vi.fn(async () => [entry({ 'text/plain': new Blob(['abc']) })]),
      writeText: vi.fn(async () => {}),
    },
    fetchFn: fetchFn as unknown as typeof fetch,
    shrink: vi.fn(async () => new File([new Uint8Array(100)], 'shrunk.jpg', { type: 'image/jpeg' })),
    copyImage: vi.fn(async () => {}),
    makeThumb: vi.fn(async () => null),
  }
  return { ...base, ...overrides, fetchFn: (overrides.fetchFn ?? base.fetchFn) as typeof fetch }
}

const PNG_BLOB = (size = 8) => new Blob([new Uint8Array(size)], { type: 'image/png' })

describe('sendClipboardToServer', () => {
  // iOS は await の後の read() を NotAllowedError で弾く (docs/92 §8)。
  // 非同期関数でも、最初の await までは同期で走るので呼び出しの時点で read 済みでなければならない
  test('read() は呼び出しの同期部で呼ぶ', () => {
    const d = deps()

    void sendClipboardToServer(d)

    expect(d.clipboard.read).toHaveBeenCalledTimes(1)
  })

  test('文字は JSON で PUT /api/clipboard へ送り、メタを返す', async () => {
    const d = deps()

    const meta = await sendClipboardToServer(d)

    expect(meta).toEqual(META_TEXT)
    const [url, init] = (d.fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/clipboard')
    expect(init.method).toBe('PUT')
    expect(init.body).toBe(JSON.stringify({ text: 'abc' }))
  })

  test('画像は生バイトで PUT /api/clipboard/data へ送る', async () => {
    const png = PNG_BLOB()
    const d = deps({
      clipboard: { read: async () => [entry({ 'image/png': png })], writeText: async () => {} },
      fetchFn: (async () => envelope({ slot: META_IMAGE })) as unknown as typeof fetch,
    })
    const spy = vi.spyOn(d, 'fetchFn')

    const meta = await sendClipboardToServer(d)

    expect(meta).toEqual(META_IMAGE)
    const [url, init] = spy.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(SERVER_CLIPBOARD_DATA_URL)
    expect(init.method).toBe('PUT')
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('image/png')
    expect(init.body).toBeInstanceOf(Blob)
    expect(d.shrink).not.toHaveBeenCalled()
  })

  // iOS の写真は PNG で 20〜30MB になる (docs/92 §8)
  test('10MB を超える画像は縮めてから送る', async () => {
    const big = PNG_BLOB(10 * 1024 * 1024 + 1)
    const d = deps({
      clipboard: { read: async () => [entry({ 'image/png': big })], writeText: async () => {} },
      fetchFn: (async () => envelope({ slot: META_IMAGE })) as unknown as typeof fetch,
    })
    const spy = vi.spyOn(d, 'fetchFn')

    await sendClipboardToServer(d)

    expect(d.shrink).toHaveBeenCalledTimes(1)
    const [, init] = spy.mock.calls[0] as [string, RequestInit]
    expect((init.body as Blob).size).toBe(100)
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('image/jpeg')
  })

  // 動くものを黙って止めるより、サーバの「大きすぎます」で断るほうが正直
  test('縮められない形式 (GIF) は縮めずに送る', async () => {
    const gif = new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'image/gif' })
    const d = deps({
      clipboard: { read: async () => [entry({ 'image/gif': gif })], writeText: async () => {} },
      fetchFn: (async () => failure('ファイルが大きすぎます (最大 10MB)', 413)) as unknown as typeof fetch,
    })

    await expect(sendClipboardToServer(d)).rejects.toThrow('ファイルが大きすぎます (最大 10MB)')
    expect(d.shrink).not.toHaveBeenCalled()
  })

  test('画像も文字も無ければ断る', async () => {
    const d = deps({
      clipboard: { read: async () => [entry({ 'text/html': new Blob(['<b>x</b>']) })], writeText: async () => {} },
    })

    await expect(sendClipboardToServer(d)).rejects.toThrow('クリップボードに画像も文字もありません')
    expect(d.fetchFn).not.toHaveBeenCalled()
  })

  test('空の文字は断る (サーバの枠を空にしたいなら「消す」)', async () => {
    const d = deps({
      clipboard: { read: async () => [entry({ 'text/plain': new Blob(['']) })], writeText: async () => {} },
    })

    await expect(sendClipboardToServer(d)).rejects.toThrow('クリップボードの文字が空です')
    expect(d.fetchFn).not.toHaveBeenCalled()
  })

  test('read が無い環境は理由を言って断る', async () => {
    const d = deps({ clipboard: { writeText: async () => {} } })

    await expect(sendClipboardToServer(d)).rejects.toThrow('この環境ではクリップボードを読めません')
  })

  test('サーバが断ればその文言を投げる', async () => {
    const d = deps({
      fetchFn: (async () => failure('文字が大きすぎます (最大 64KB)', 413)) as unknown as typeof fetch,
    })

    await expect(sendClipboardToServer(d)).rejects.toThrow('文字が大きすぎます (最大 64KB)')
  })

  test('応答が封筒でなくても状態コードで説明する', async () => {
    const d = deps({
      fetchFn: (async () => new Response('<html>', { status: 502 })) as unknown as typeof fetch,
    })

    await expect(sendClipboardToServer(d)).rejects.toThrow('サーバが応答しませんでした (502)')
  })
})

describe('sendFileToServer (ファイルを選んで送る)', () => {
  const MB = 1024 * 1024
  const fileOf = (name: string, type: string, size = 100) =>
    new File([new Uint8Array(size)], name, { type })
  const ok = () =>
    deps({ fetchFn: (async () => envelope({ slot: META_IMAGE })) as unknown as typeof fetch })

  test('生バイトを PUT し、元の名前を X-File-Name に URL エンコードで添える', async () => {
    const d = ok()
    const spy = vi.spyOn(d, 'fetchFn')
    const file = fileOf('資料 1.csv', 'text/csv')

    const meta = await sendFileToServer(file, d)

    expect(meta).toEqual(META_IMAGE)
    const [url, init] = spy.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(SERVER_CLIPBOARD_DATA_URL)
    expect(init.method).toBe('PUT')
    const headers = init.headers as Record<string, string>
    expect(headers['Content-Type']).toBe('text/csv')
    expect(headers['X-File-Name']).toBe(encodeURIComponent('資料 1.csv'))
    expect(init.body).toBe(file)
  })

  test('種類が分からないファイルは octet-stream で送る (形式の判定はサーバの仕事)', async () => {
    const d = ok()
    const spy = vi.spyOn(d, 'fetchFn')

    await sendFileToServer(fileOf('a.heic', ''), d)

    const [, init] = spy.mock.calls[0] as [string, RequestInit]
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/octet-stream')
  })

  test('空のファイルは送らない', async () => {
    const d = ok()
    const spy = vi.spyOn(d, 'fetchFn')

    await expect(sendFileToServer(fileOf('a.txt', 'text/plain', 0), d)).rejects.toThrow(
      'ファイルが空です',
    )
    expect(spy).not.toHaveBeenCalled()
  })

  // 必要なら変換する: 10MB を超える写真は縮めて送る (動画のように縮められないものは除く)
  test('10MB を超える写真は縮めてから送る', async () => {
    const d = ok()
    const spy = vi.spyOn(d, 'fetchFn')

    await sendFileToServer(fileOf('big.png', 'image/png', 11 * MB), d)

    expect(d.shrink).toHaveBeenCalledTimes(1)
    const [, init] = spy.mock.calls[0] as [string, RequestInit]
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('image/jpeg')
    expect((init.headers as Record<string, string>)['X-File-Name']).toBe('shrunk.jpg')
  })

  test('10MB 以下の写真は触らない (原本のまま)', async () => {
    const d = ok()

    await sendFileToServer(fileOf('photo.jpg', 'image/jpeg', 9 * MB), d)

    expect(d.shrink).not.toHaveBeenCalled()
  })

  test('縮められない形式 (GIF) の 10MB 超は送る前に断る', async () => {
    const d = ok()
    const spy = vi.spyOn(d, 'fetchFn')

    await expect(sendFileToServer(fileOf('a.gif', 'image/gif', 11 * MB), d)).rejects.toThrow(
      'ファイルが大きすぎます (最大 10MB)',
    )
    expect(spy).not.toHaveBeenCalled()
  })

  test('動画は 30MB まで。超えれば送る前に断る', async () => {
    const d = ok()

    await sendFileToServer(fileOf('a.mp4', 'video/mp4', 25 * MB), d)
    await expect(sendFileToServer(fileOf('b.mp4', 'video/mp4', 31 * MB), d)).rejects.toThrow(
      'ファイルが大きすぎます (最大 30MB)',
    )
  })

  // type が空で来る形式 (Windows の mov など) は、拡張子で動画と見て 30MB まで通す
  test('type が空でも .mov は動画として 30MB まで通す', async () => {
    const d = ok()

    await sendFileToServer(fileOf('IMG_1.MOV', '', 25 * MB), d)
  })

  test('zip や Office など、動画でも写真でもない物は 10MB で止める', async () => {
    const d = ok()

    await expect(
      sendFileToServer(fileOf('a.zip', 'application/zip', 11 * MB), d),
    ).rejects.toThrow('ファイルが大きすぎます (最大 10MB)')
    await expect(sendFileToServer(fileOf('a.docx', '', 11 * MB), d)).rejects.toThrow(
      'ファイルが大きすぎます (最大 10MB)',
    )
  })

  test('PDF など写真以外の 10MB 超は断る', async () => {
    const d = ok()

    await expect(
      sendFileToServer(fileOf('a.pdf', 'application/pdf', 11 * MB), d),
    ).rejects.toThrow('ファイルが大きすぎます (最大 10MB)')
  })

  test('サーバが断ればその文言を投げる', async () => {
    const d = deps({
      fetchFn: (async () =>
        failure('ファイルが空です', 400)) as unknown as typeof fetch,
    })

    await expect(sendFileToServer(fileOf('a.zip', 'application/zip'), d)).rejects.toThrow(
      'ファイルが空です',
    )
  })
})

describe('receiveFromServer', () => {
  test('文字は writeText に渡す', async () => {
    const d = deps()

    await receiveFromServer(META_TEXT as never, d)

    expect(d.clipboard.writeText).toHaveBeenCalledWith('abc')
    expect(d.copyImage).not.toHaveBeenCalled()
  })

  test('画像は PNG 化つきのコピー関数に配信の URL を渡す', async () => {
    const d = deps()

    await receiveFromServer(META_IMAGE as never, d)

    expect(d.copyImage).toHaveBeenCalledWith(SERVER_CLIPBOARD_DATA_URL)
    expect(d.clipboard.writeText).not.toHaveBeenCalled()
  })

  // 文字は同期で書く。画像は copyImage が同期部で ClipboardItem を作る
  test('writeText は呼び出しの同期部で呼ぶ', () => {
    const d = deps()

    void receiveFromServer(META_TEXT as never, d)

    expect(d.clipboard.writeText).toHaveBeenCalledTimes(1)
  })

  // 動画・音声・PDF・テキストのファイルは、ブラウザからクリップボードに載せる手段が無い。
  // 受け取りは「保存」のリンクで、ここへ来るのは呼ぶ側の取り違え
  test('クリップボードに載せられない種類は断る', async () => {
    const d = deps()
    const video = { kind: 'video', bytes: 1, updatedAt: 'x', mime: 'video/mp4' }

    await expect(receiveFromServer(video as never, d)).rejects.toThrow(
      'この種類のファイルはクリップボードに載せられません',
    )
    expect(d.copyImage).not.toHaveBeenCalled()
  })

  test('writeText が無い環境は理由を言って断る', async () => {
    const d = deps({ clipboard: {} })

    await expect(receiveFromServer(META_TEXT as never, d)).rejects.toThrow(
      'この環境ではクリップボードに書けません',
    )
  })
})

describe('fetchServerSlot / clearServerSlot', () => {
  test('メタを返す。無ければ null', async () => {
    const some = deps({ fetchFn: (async () => envelope({ slot: META_TEXT })) as unknown as typeof fetch })
    const none = deps({ fetchFn: (async () => envelope({ slot: null })) as unknown as typeof fetch })

    expect(await fetchServerSlot(some)).toEqual(META_TEXT)
    expect(await fetchServerSlot(none)).toBeNull()
  })

  // 2026-11-01〜12-13 に本番の nginx が /api/clipboard へ 301 を返していた。ブラウザは
  // 301 を期限なしで覚えるので、サーバを直しても覚えた端末だけ「Failed to fetch」が続いた
  test('メタは HTTP キャッシュを通さずに読む (覚えた転送を踏まない)', async () => {
    const d = deps({ fetchFn: (async () => envelope({ slot: null })) as unknown as typeof fetch })
    const spy = vi.spyOn(d, 'fetchFn')

    await fetchServerSlot(d)

    expect((spy.mock.calls[0]?.[1] as RequestInit).cache).toBe('no-store')
  })

  test('取れなければ投げる', async () => {
    const d = deps({ fetchFn: (async () => failure('ログインが必要です', 401)) as unknown as typeof fetch })

    await expect(fetchServerSlot(d)).rejects.toThrow('ログインが必要です')
  })

  test('消すは DELETE', async () => {
    const d = deps({ fetchFn: (async () => envelope({ slot: null })) as unknown as typeof fetch })
    const spy = vi.spyOn(d, 'fetchFn')

    await clearServerSlot(d)

    expect(spy.mock.calls[0]?.[0]).toBe('/api/clipboard')
    expect((spy.mock.calls[0]?.[1] as RequestInit).method).toBe('DELETE')
  })
})

describe('serverClipboardErrorMessage', () => {
  const notAllowed = Object.assign(new Error('x'), { name: 'NotAllowedError' })

  test('送るときの NotAllowedError は読み取りが許可されなかった', () => {
    expect(serverClipboardErrorMessage(notAllowed, 'send')).toBe(
      'クリップボードの読み取りが許可されませんでした',
    )
  })

  test('受け取るときの NotAllowedError は書き込みが許可されなかった', () => {
    expect(serverClipboardErrorMessage(notAllowed, 'receive')).toBe(
      'クリップボードへの書き込みが許可されませんでした',
    )
  })

  test('それ以外はメッセージをそのまま', () => {
    expect(serverClipboardErrorMessage(new Error('boom'), 'send')).toBe('boom')
  })
})

// 共有シートは押した直後の同期部で呼ぶ必要がある (iOS の transient activation)。
// 先に取っておけば、2 回目の押下を通信なしで共有に回せる (動画プレイヤーと同じ二段構え)
describe('createSlotBytesLoader', () => {
  const bytesResponse = (type = 'video/mp4') =>
    new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': type } })

  test('取得して、バイト列と mime を返す', async () => {
    const fetchFn = vi.fn(async () => bytesResponse())
    const loader = createSlotBytesLoader(fetchFn as unknown as typeof fetch)

    const data = await loader.load()

    expect(data.mime).toBe('video/mp4')
    expect([...data.bytes]).toEqual([1, 2, 3])
    expect(fetchFn).toHaveBeenCalledWith(SERVER_CLIPBOARD_DATA_URL)
  })

  test('取得済みなら通信しない。同時に呼んでも 1 回だけ', async () => {
    const fetchFn = vi.fn(async () => bytesResponse())
    const loader = createSlotBytesLoader(fetchFn as unknown as typeof fetch)

    await Promise.all([loader.load(), loader.load()])
    expect(loader.cached()).not.toBeNull()
    await loader.load()

    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  test('失敗したら覚えず、次はもう一度取りに行く', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(failure('サーバのクリップボードにファイルがありません', 404))
      .mockResolvedValueOnce(bytesResponse())
    const loader = createSlotBytesLoader(fetchFn as unknown as typeof fetch)

    await expect(loader.load()).rejects.toThrow('ファイルを取得できませんでした (HTTP 404)')
    expect(loader.cached()).toBeNull()

    await expect(loader.load()).resolves.toMatchObject({ mime: 'video/mp4' })
  })
})

// 動画と PDF の見本の絵はクライアントで作り、本体を置いた後に貼る (docs/115 §1-3)
describe('attachThumbToServer', () => {
  const VIDEO = {
    kind: 'video',
    bytes: 10,
    updatedAt: '2026-10-26T06:00:00.000Z',
    mime: 'video/mp4',
  } as const
  const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' })
  const file = new File([new Uint8Array([1])], 'a.mp4', { type: 'video/mp4' })

  test('絵を作り、本体の版を添えて PUT し、貼れたメタを返す', async () => {
    const d = deps({
      fetchFn: (async () => envelope({ slot: { ...VIDEO, hasThumb: true } })) as unknown as typeof fetch,
      makeThumb: vi.fn(async () => jpeg),
    })
    const spy = vi.spyOn(d, 'fetchFn')

    const meta = await attachThumbToServer(file, VIDEO, d)

    expect(meta).toMatchObject({ hasThumb: true })
    expect(d.makeThumb).toHaveBeenCalledWith(file, 'video')
    const [url, init] = spy.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/clipboard/thumb')
    expect(init.method).toBe('PUT')
    expect((init.headers as Record<string, string>)['X-Slot-Version']).toBe(VIDEO.updatedAt)
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('image/jpeg')
    expect(init.body).toBe(jpeg)
  })

  test('絵が既にある・動画でも PDF でもないときは何もしない', async () => {
    const d = deps({ makeThumb: vi.fn(async () => jpeg) })
    const spy = vi.spyOn(d, 'fetchFn')

    expect(await attachThumbToServer(file, { ...VIDEO, hasThumb: true }, d)).toBeNull()
    expect(await attachThumbToServer(file, { ...VIDEO, kind: 'image', mime: 'image/png' }, d)).toBeNull()
    expect(d.makeThumb).not.toHaveBeenCalled()
    expect(spy).not.toHaveBeenCalled()
  })

  test('絵を作れなければ送らない', async () => {
    const d = deps({ makeThumb: vi.fn(async () => null) })
    const spy = vi.spyOn(d, 'fetchFn')

    expect(await attachThumbToServer(file, VIDEO, d)).toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })

  // 見本は派生物。置き直された (409)・失敗は知らせず、本体はそのまま
  test.each([
    ['置き直された', 409],
    ['枠が無い', 404],
    ['大きすぎる', 413],
  ])('%s (%i) は黙って null', async (_name, status) => {
    const d = deps({
      fetchFn: (async () => failure('x', status)) as unknown as typeof fetch,
      makeThumb: vi.fn(async () => jpeg),
    })

    expect(await attachThumbToServer(file, VIDEO, d)).toBeNull()
  })

  test('通信の失敗も黙って null', async () => {
    const d = deps({
      fetchFn: (async () => Promise.reject(new Error('offline'))) as unknown as typeof fetch,
      makeThumb: vi.fn(async () => jpeg),
    })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(await attachThumbToServer(file, VIDEO, d)).toBeNull()
    spy.mockRestore()
  })
})
