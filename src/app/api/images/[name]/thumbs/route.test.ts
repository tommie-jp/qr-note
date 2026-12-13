import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { POST as PostFn } from './route'

// 後からのサムネの付け足しの口 (docs/72 §後から作る)。門番 (ログイン・CSRF・
// デモ・大きさ・名前) と、付け足しへの受け渡しを固定する。付け足しそのものは
// lib/attachments/videoThumbFill.test.ts

const mocks = vi.hoisted(() => ({
  sessionToken: null as string | null,
  validToken: 'valid-session-token',
  fill: vi.fn(),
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

vi.mock('@/lib/attachments/videoThumbFill', () => ({ fillVideoThumbs: mocks.fill }))

const VIDEO_NAME = '2232f915-45fe-4121-836f-0fa6bbd9c4dc.mp4'
const IMAGE_NAME = '0421547b-ee29-4613-a6d4-da0f41f94054.png'

async function post(): Promise<typeof PostFn> {
  return (await import('./route')).POST
}

function thumbsRequest(
  name: string,
  { frames = 3, headers }: { frames?: number; headers?: Record<string, string> } = {},
): [Request, { params: Promise<{ name: string }> }] {
  const form = new FormData()
  form.set('thumb', new File(['poster'], 'poster.jpg'))
  for (let index = 0; index < frames; index += 1) {
    form.append('thumbFrames', new File([`frame${index}`], `frame${index}.jpg`))
  }
  return [
    new Request(`http://localhost/api/images/${name}/thumbs`, {
      method: 'POST',
      body: form,
      headers,
    }),
    { params: Promise.resolve({ name }) },
  ]
}

beforeEach(() => {
  mocks.sessionToken = mocks.validToken
  mocks.fill.mockReset()
  mocks.fill.mockResolvedValue({ poster: true, anim: true })
  vi.unstubAllEnvs()
})

describe('POST /api/images/[name]/thumbs', () => {
  test('未ログインは 401 (付け足しに届かない)', async () => {
    mocks.sessionToken = null
    const POST = await post()

    const res = await POST(...thumbsRequest(VIDEO_NAME))

    expect(res.status).toBe(401)
    expect(mocks.fill).not.toHaveBeenCalled()
  })

  test('クロスサイトからの呼び出しは 403', async () => {
    const POST = await post()

    const res = await POST(
      ...thumbsRequest(VIDEO_NAME, { headers: { 'sec-fetch-site': 'cross-site' } }),
    )

    expect(res.status).toBe(403)
    expect(mocks.fill).not.toHaveBeenCalled()
  })

  test('別オリジンからの送信は 403', async () => {
    const POST = await post()

    const res = await POST(
      ...thumbsRequest(VIDEO_NAME, { headers: { origin: 'https://evil.example' } }),
    )

    expect(res.status).toBe(403)
  })

  test('デモでは閉じる', async () => {
    vi.stubEnv('DEMO_MODE', '1')
    const POST = await post()

    const res = await POST(...thumbsRequest(VIDEO_NAME))

    expect(res.status).toBe(403)
    expect(mocks.fill).not.toHaveBeenCalled()
  })

  test('申告の大きさが上限を超える本文は読まずに 413', async () => {
    const POST = await post()

    const res = await POST(
      ...thumbsRequest(VIDEO_NAME, { headers: { 'content-length': String(3 * 1024 * 1024) } }),
    )

    expect(res.status).toBe(413)
    expect(mocks.fill).not.toHaveBeenCalled()
  })

  test('動画の保存名でなければ 400 (画像のサムネはサーバが作る)', async () => {
    const POST = await post()

    const res = await POST(...thumbsRequest(IMAGE_NAME))

    expect(res.status).toBe(400)
    expect(mocks.fill).not.toHaveBeenCalled()
  })

  test('行が無ければ 404', async () => {
    mocks.fill.mockResolvedValue(null)
    const POST = await post()

    const res = await POST(...thumbsRequest(VIDEO_NAME))

    expect(res.status).toBe(404)
  })

  test('poster とコマを付け足しへ渡し、どの絵があるかを返す', async () => {
    mocks.fill.mockResolvedValue({ poster: true, anim: false })
    const POST = await post()

    const res = await POST(...thumbsRequest(VIDEO_NAME, { frames: 3 }))

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      success: true,
      data: { poster: true, anim: false },
      error: null,
    })
    const [name, sources] = mocks.fill.mock.calls[0]
    expect(name).toBe(VIDEO_NAME)
    expect(new TextDecoder().decode(sources.videoThumb)).toBe('poster')
    expect(sources.videoFrames.map((frame: Uint8Array) => new TextDecoder().decode(frame))).toEqual([
      'frame0',
      'frame1',
      'frame2',
    ])
  })

  test('コマは上限の枚数で切る', async () => {
    const POST = await post()

    await POST(...thumbsRequest(VIDEO_NAME, { frames: 12 }))

    expect(mocks.fill.mock.calls[0][1].videoFrames).toHaveLength(8)
  })
})
