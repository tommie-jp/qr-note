import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MULTIPART_OVERHEAD_BYTES } from '@/lib/uploads/limits'
import { mp4WithHandlers } from '@/lib/uploads/sniff/__fixtures__/media'
import { POST } from './route'

// Web 画像の投稿の口 (docs/137 §4・§5)。
//
// 認証の判定 (auth/requestAuth.ts) とクロスサイトの判定は本物を通し、DB を叩く
// findActiveSession と、Next.js のリクエストスコープが要る cookies() だけを差し替える
// (images.test.ts と同じ流儀。判定ごとモックすると認証が壊れても緑のままになる)。
// 保存 (storeAttachment) とノートの作成 (saveNote) は DB に触るので差し替え、
// 「何を渡したか」を見る
const mocks = vi.hoisted(() => ({
  sessionToken: null as string | null,
  validToken: 'valid-session-token',
  storeAttachment: vi.fn(),
  saveNote: vi.fn(),
  fetchXVideo: vi.fn(),
}))

vi.mock('next/headers', async () => {
  const { SESSION_COOKIE_NAME } = await import('@/lib/auth/sessionToken')
  return {
    headers: async () => new Headers(),
    cookies: async () => ({
      get: (name: string) =>
        name === SESSION_COOKIE_NAME && mocks.sessionToken !== null
          ? { name, value: mocks.sessionToken }
          : undefined,
    }),
  }
})

vi.mock('@/lib/auth/sessionStore', () => ({
  findActiveSession: async (token: string) =>
    token === mocks.validToken
      ? { userName: 'tommie', expiresAt: new Date('2099-01-01T00:00:00.000Z'), createdAt: new Date() }
      : null,
}))

vi.mock('@/lib/attachments/store', () => ({
  storeAttachment: (bytes: Uint8Array, options: unknown) => mocks.storeAttachment(bytes, options),
}))

vi.mock('@/lib/commands/noteCommands', () => ({
  saveNote: (...args: unknown[]) => mocks.saveNote(...args),
}))

// X の動画の取得 (docs/137 §3-5)。外へ出ないよう差し替え、何を頼んだかを見る
vi.mock('@/lib/webClip/xVideo', () => ({
  fetchXVideo: (id: string, index: number) => mocks.fetchXVideo(id, index),
}))

vi.mock('@/lib/prefs/photoMetaStore', () => ({
  loadPhotoMetaMode: async () => 'strip',
}))

// route は @/lib/db を import し、db.ts は読み込み時に DATABASE_URL を要求する。
// 到達不能なダミーを置く (DB に触れたら接続エラーで落ちる = 触らない契約のテスト)
process.env.DATABASE_URL ??= 'postgresql://unused:unused@127.0.0.1:1/unused'

const EXTENSION = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop'
const IMAGE_URL = '/api/images/0193a0b0-0000-7000-8000-000000000001.png'

// 1x1 の PNG
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
// 最小の WAV (sniffAudioFormat は先頭の RIFF/WAVE だけを見る)
const WAV_BYTES = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x38, 0x00, 0x00, 0x00]),
  Buffer.from('WAVE'),
  Buffer.alloc(52, 0x41),
])

interface ClipFields {
  file?: Blob
  title?: string
  source?: string
  xVideo?: string
  videoMode?: string
  videoUrl?: string
}

function clipRequest(
  fields: ClipFields = { file: new Blob([PNG_BYTES]) },
  headers: Record<string, string> = { origin: EXTENSION, 'sec-fetch-site': 'none' },
): Request {
  const form = new FormData()
  if (fields.file) form.set('file', fields.file, 'a.png')
  if (fields.title !== undefined) form.set('title', fields.title)
  if (fields.source !== undefined) form.set('source', fields.source)
  if (fields.xVideo !== undefined) form.set('xVideo', fields.xVideo)
  if (fields.videoMode !== undefined) form.set('videoMode', fields.videoMode)
  if (fields.videoUrl !== undefined) form.set('videoUrl', fields.videoUrl)
  return new Request('http://localhost/api/clip', {
    method: 'POST',
    body: form,
    headers: { host: 'localhost', ...headers },
  })
}

async function envelope(response: Response) {
  return { status: response.status, body: await response.json() }
}

beforeEach(() => {
  mocks.sessionToken = mocks.validToken
  vi.stubEnv('CLIP_EXTENSION_ORIGIN', EXTENSION)
  vi.stubEnv('DEMO_MODE', '')
  mocks.storeAttachment.mockReset().mockResolvedValue({
    ok: true,
    url: IMAGE_URL,
    name: IMAGE_URL.slice(IMAGE_URL.lastIndexOf('/') + 1),
    isImage: true,
  })
  mocks.saveNote
    .mockReset()
    .mockImplementation(async (itemId: string) => ({ ok: true, item: { itemId } }))
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('断る順 (デモ → ログイン → 口の有効化 → Origin → 大きさ)', () => {
  test('デモでは 403 (ログインより先)', async () => {
    vi.stubEnv('DEMO_MODE', '1')
    mocks.sessionToken = null
    const { status, body } = await envelope(await POST(clipRequest()))
    expect(status).toBe(403)
    expect(body.error).toBe('デモモードでは利用できません')
  })

  test('未ログインは 401', async () => {
    mocks.sessionToken = null
    const { status } = await envelope(await POST(clipRequest()))
    expect(status).toBe(401)
  })

  test('第三者のページからの呼び出し (cross-site) は 403', async () => {
    const response = await POST(
      clipRequest(undefined, { origin: EXTENSION, 'sec-fetch-site': 'cross-site' }),
    )
    expect(response.status).toBe(403)
    expect(mocks.storeAttachment).not.toHaveBeenCalled()
  })

  test('CLIP_EXTENSION_ORIGIN が未設定なら口ごと 403', async () => {
    vi.stubEnv('CLIP_EXTENSION_ORIGIN', '')
    const { status, body } = await envelope(await POST(clipRequest()))
    expect(status).toBe(403)
    expect(body.error).toBe('Web 画像の投稿は有効になっていません')
  })

  test('別の Origin は 403 (同一オリジン・別の拡張・Origin 無し)', async () => {
    for (const origin of ['http://localhost', 'chrome-extension://zzzz', null]) {
      const headers: Record<string, string> = { 'sec-fetch-site': 'none' }
      if (origin !== null) headers.origin = origin
      const response = await POST(clipRequest(undefined, headers))
      expect(response.status, String(origin)).toBe(403)
    }
    expect(mocks.storeAttachment).not.toHaveBeenCalled()
  })

  test('Content-Length が動画の上限を超えれば本文を読まず 413', async () => {
    const request = clipRequest(undefined, {
      origin: EXTENSION,
      'sec-fetch-site': 'none',
      'content-length': String(30 * 1024 * 1024 + MULTIPART_OVERHEAD_BYTES + 1),
    })
    const response = await POST(request)
    expect(response.status).toBe(413)
    expect(mocks.storeAttachment).not.toHaveBeenCalled()
  })
})

describe('中身の検査', () => {
  test('file が無ければ 400', async () => {
    const response = await POST(clipRequest({ title: 't' }))
    expect(response.status).toBe(400)
  })

  test('画像の上限 (10MB) を超える画像は 400 (動画の 30MB までは受けない)', async () => {
    const big = Buffer.concat([PNG_BYTES, Buffer.alloc(10 * 1024 * 1024)])
    const { status, body } = await envelope(await POST(clipRequest({ file: new Blob([big]) })))
    expect(status).toBe(400)
    expect(body.error).toContain('10MB')
    expect(mocks.storeAttachment).not.toHaveBeenCalled()
  })

  test('file が動画の上限 (30MB) を超えれば中身を読まずに 400', async () => {
    const big = new Blob([new Uint8Array(30 * 1024 * 1024 + 1)])
    const { status, body } = await envelope(await POST(clipRequest({ file: big })))
    expect(status).toBe(400)
    expect(body.error).toContain('30MB')
    expect(mocks.storeAttachment).not.toHaveBeenCalled()
  })

  test('画像でも動画でもなければ 400 (保存しない)', async () => {
    const { status, body } = await envelope(
      await POST(clipRequest({ file: new Blob([WAV_BYTES]) })),
    )
    expect(status).toBe(400)
    expect(body.error).toBe('画像か動画ではないので投稿できません')
    expect(mocks.storeAttachment).not.toHaveBeenCalled()
    expect(mocks.saveNote).not.toHaveBeenCalled()
  })

  test('保存で断られたら理由を 400 で返し、ノートは作らない', async () => {
    mocks.storeAttachment.mockResolvedValue({ ok: false, reason: '画像を読み込めませんでした' })
    const { status, body } = await envelope(await POST(clipRequest()))
    expect(status).toBe(400)
    expect(body.error).toBe('画像を読み込めませんでした')
    expect(mocks.saveNote).not.toHaveBeenCalled()
  })
})

describe('投稿できたとき', () => {
  test('画像を保存し、題・画像・出典の本文で新規ノートを作って id を返す', async () => {
    const response = await POST(
      clipRequest({
        file: new Blob([PNG_BYTES]),
        title: '# 題 #タグ',
        source: 'https://x.com/u/status/1',
      }),
    )
    const { status, body } = await envelope(response)
    expect(status).toBe(201)
    expect(response.headers.get('cache-control')).toBe('no-store')

    const [itemId, memo, base, checkpoint] = mocks.saveNote.mock.calls[0]
    expect(body).toEqual({ success: true, data: { itemId }, error: null })
    expect(itemId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(memo).toBe(
      `♯ 題 ♯タグ\n\n![](${IMAGE_URL})\n\n出典: <https://x.com/u/status/1>\n\n#webclip\n`,
    )
    expect(base).toEqual({ kind: 'new' })
    expect(checkpoint).toBe(false)
  })

  test('画像の上限と撮影情報の設定を保存に渡す', async () => {
    await POST(clipRequest())
    const [bytes, options] = mocks.storeAttachment.mock.calls[0]
    expect(Buffer.from(bytes)).toEqual(PNG_BYTES)
    expect(options.maxBytes).toBe(10 * 1024 * 1024)
    expect(await options.photoMeta()).toBe('strip')
  })

  test('危ない出典は捨て、題が無くても作る', async () => {
    const response = await POST(
      clipRequest({ file: new Blob([PNG_BYTES]), source: 'javascript:alert(1)' }),
    )
    expect(response.status).toBe(201)
    expect(mocks.saveNote.mock.calls[0][1]).toBe(`![](${IMAGE_URL})\n\n#webclip\n`)
  })

  test('ノートの作成が例外で落ちたら 500 (中身は出さない)', async () => {
    mocks.saveNote.mockRejectedValue(new Error('db down: secret detail'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { status, body } = await envelope(await POST(clipRequest()))
    expect(status).toBe(500)
    expect(JSON.stringify(body)).not.toContain('secret detail')
  })
})

// x.com の動画 (docs/137 §3-5)。拡張は投稿の URL と videoMode (save / link) を送る
describe('X の動画', () => {
  const POST_URL = 'https://x.com/Ayu_Saeki/status/2131222580606464439/video/1'
  // 映像トラックを持つ最小の mp4 (sniffVideoFormat は hdlr の vide まで見る)
  const MP4 = mp4WithHandlers('isom', ['vide', 'soun'])
  const VIDEO_URL = '/api/images/0193a0b0-0000-7000-8000-000000000002.mp4'

  test('link は保存せず、組み直した投稿の URL を貼る', async () => {
    const response = await POST(
      clipRequest({
        xVideo: `${POST_URL}?x=)![p](javascript:alert(1))`,
        videoMode: 'link',
        title: 'Ayu on X',
        source: 'https://x.com/Ayu_Saeki/status/2131222580606464439',
      }),
    )
    expect(response.status).toBe(201)
    expect(mocks.fetchXVideo).not.toHaveBeenCalled()
    expect(mocks.storeAttachment).not.toHaveBeenCalled()
    expect(mocks.saveNote.mock.calls[0][1]).toBe(
      `Ayu on X\n\n![](${POST_URL})\n\n出典: <https://x.com/Ayu_Saeki/status/2131222580606464439>\n\n#webclip\n`,
    )
  })

  test('save は X から mp4 とポスターを取り、保存して ![video](…) を貼る', async () => {
    const poster = new Uint8Array([1, 2, 3])
    mocks.fetchXVideo.mockResolvedValue({ ok: true, video: new Uint8Array(MP4), poster })
    mocks.storeAttachment.mockResolvedValue({ ok: true, url: VIDEO_URL, name: 'v.mp4', isImage: false })
    const response = await POST(clipRequest({ xVideo: POST_URL, videoMode: 'save' }))
    expect(response.status).toBe(201)
    expect(mocks.fetchXVideo).toHaveBeenCalledWith('2131222580606464439', 1)
    const [, options] = mocks.storeAttachment.mock.calls[0]
    expect(options.videoThumb).toBe(poster)
    expect(mocks.saveNote.mock.calls[0][1]).toBe(`![video](${VIDEO_URL})\n\n#webclip\n`)
  })

  test('X から取れなければ理由つきの 502 で、ノートは作らない', async () => {
    mocks.fetchXVideo.mockResolvedValue({ ok: false, reason: '動画が大きすぎます (最大 30MB)' })
    const { status, body } = await envelope(
      await POST(clipRequest({ xVideo: POST_URL, videoMode: 'save' })),
    )
    expect(status).toBe(502)
    expect(body.error).toBe('動画が大きすぎます (最大 30MB)')
    expect(mocks.saveNote).not.toHaveBeenCalled()
  })

  test('取得が例外 (時間切れ) でも中身を出さずに 502', async () => {
    mocks.fetchXVideo.mockRejectedValue(new Error('aborted: secret detail'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { status, body } = await envelope(
      await POST(clipRequest({ xVideo: POST_URL, videoMode: 'save' })),
    )
    expect(status).toBe(502)
    expect(JSON.stringify(body)).not.toContain('secret detail')
  })

  test('届いた物が動画でなければ保存しない', async () => {
    mocks.fetchXVideo.mockResolvedValue({ ok: true, video: new Uint8Array(PNG_BYTES), poster: null })
    const response = await POST(clipRequest({ xVideo: POST_URL, videoMode: 'save' }))
    expect(response.status).toBe(502)
    expect(mocks.storeAttachment).not.toHaveBeenCalled()
  })

  test('X の投稿の URL でない・videoMode が無い / 違うと 400', async () => {
    for (const fields of [
      { xVideo: 'https://example.com/a/status/1', videoMode: 'link' },
      { xVideo: POST_URL },
      { xVideo: POST_URL, videoMode: 'other' },
    ]) {
      const response = await POST(clipRequest(fields))
      expect(response.status, JSON.stringify(fields)).toBe(400)
    }
    expect(mocks.saveNote).not.toHaveBeenCalled()
  })
})

// X 以外の Web の動画 (docs/137 §3-6)。保存は拡張が取った mp4 などを file で送り、
// URL だけは videoUrl で送る
describe('Web の動画', () => {
  const MP4 = mp4WithHandlers('isom', ['vide', 'soun'])
  const VIDEO_URL = '/api/images/0193a0b0-0000-7000-8000-000000000003.mp4'

  test('file が動画なら保存して ![video](…) を貼る', async () => {
    mocks.storeAttachment.mockResolvedValue({ ok: true, url: VIDEO_URL, name: 'v.mp4', isImage: false })
    const response = await POST(
      clipRequest({ file: new Blob([new Uint8Array(MP4)]), source: 'https://example.com/page' }),
    )
    expect(response.status).toBe(201)
    expect(mocks.storeAttachment).toHaveBeenCalledTimes(1)
    expect(mocks.saveNote.mock.calls[0][1]).toBe(
      `![video](${VIDEO_URL})\n\n出典: <https://example.com/page>\n\n#webclip\n`,
    )
  })

  test('videoUrl は保存せず、記法から抜けない形にして貼る', async () => {
    const response = await POST(
      clipRequest({ videoUrl: 'https://example.com/v/a b(1).mp4?x=)![p](javascript:1)' }),
    )
    expect(response.status).toBe(201)
    expect(mocks.storeAttachment).not.toHaveBeenCalled()
    expect(mocks.saveNote.mock.calls[0][1]).toBe(
      '![](https://example.com/v/a%20b%281%29.mp4?x=%29![p]%28javascript:1%29)\n\n#webclip\n',
    )
  })

  test('http / https でない videoUrl は 400', async () => {
    for (const videoUrl of ['javascript:alert(1)', 'blob:https://example.com/1', 'data:video/mp4,']) {
      const response = await POST(clipRequest({ videoUrl }))
      expect(response.status, videoUrl).toBe(400)
    }
    expect(mocks.saveNote).not.toHaveBeenCalled()
  })
})
