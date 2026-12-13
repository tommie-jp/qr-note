import sharp from 'sharp'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { isAnimatedWebp } from '@/lib/video/videoAnim'

// 後からのサムネの付け足し (docs/72 §後から作る)。DB は差し替え、絵は本物の
// sharp で作る — 「空いている列だけを埋める」を固定する

const mocks = vi.hoisted(() => ({
  row: null as { poster: boolean; anim: boolean } | null,
  updateMany: vi.fn(async (_args: unknown) => ({ count: 1 })),
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({
  prisma: {
    $queryRaw: async () => (mocks.row === null ? [] : [mocks.row]),
    image: { updateMany: mocks.updateMany },
  },
}))

const NAME = '2232f915-45fe-4121-836f-0fa6bbd9c4dc.mp4'

async function jpeg(shade: number): Promise<Uint8Array<ArrayBuffer>> {
  const buffer = await sharp({
    create: { width: 64, height: 48, channels: 3, background: { r: shade, g: 80, b: 200 - shade } },
  })
    .jpeg()
    .toBuffer()
  return new Uint8Array(buffer)
}

async function frames(count: number): Promise<Uint8Array<ArrayBuffer>[]> {
  return Promise.all(Array.from({ length: count }, (_, index) => jpeg(index * 30)))
}

async function fill(sources: Parameters<typeof import('./videoThumbFill').fillVideoThumbs>[1]) {
  const { fillVideoThumbs } = await import('./videoThumbFill')
  return fillVideoThumbs(NAME, sources)
}

beforeEach(() => {
  mocks.row = { poster: false, anim: false }
  mocks.updateMany.mockClear()
})

describe('fillVideoThumbs', () => {
  test('行が無ければ null', async () => {
    mocks.row = null

    expect(await fill({ videoThumb: await jpeg(10), videoFrames: await frames(4) })).toBeNull()
    expect(mocks.updateMany).not.toHaveBeenCalled()
  })

  test('poster も動くサムネも無い動画に両方を付ける', async () => {
    const state = await fill({ videoThumb: await jpeg(10), videoFrames: await frames(4) })

    expect(state).toEqual({ poster: true, anim: true })
    // 空いているときだけ書く (同時に来た別の端末の絵を上書きしない)
    const calls = mocks.updateMany.mock.calls.map(([args]) => args as unknown as {
      where: Record<string, unknown>
      data: { thumb?: Uint8Array; thumbAnim?: Uint8Array }
    })
    expect(calls.map((call) => call.where)).toEqual([
      { name: NAME, thumb: null },
      { name: NAME, thumbAnim: null },
    ])
    expect(isAnimatedWebp(calls[1].data.thumbAnim!)).toBe(true)
  })

  test('既にある絵は作り直さない (immutable で配っているため)', async () => {
    mocks.row = { poster: true, anim: true }

    const state = await fill({ videoThumb: await jpeg(10), videoFrames: await frames(4) })

    expect(state).toEqual({ poster: true, anim: true })
    expect(mocks.updateMany).not.toHaveBeenCalled()
  })

  test('poster のある動画には動くサムネだけを足す', async () => {
    mocks.row = { poster: true, anim: false }

    const state = await fill({ videoThumb: await jpeg(10), videoFrames: await frames(4) })

    expect(state).toEqual({ poster: true, anim: true })
    expect(mocks.updateMany).toHaveBeenCalledTimes(1)
  })

  test('コマが足りなければ動くサムネは付けず、poster だけ付ける', async () => {
    const state = await fill({ videoThumb: await jpeg(10), videoFrames: await frames(2) })

    expect(state).toEqual({ poster: true, anim: false })
  })

  test('絵でない物は受けない', async () => {
    const junk = new Uint8Array(new TextEncoder().encode('<svg onload=alert(1)>'))

    const state = await fill({ videoThumb: junk, videoFrames: [junk, junk, junk] })

    expect(state).toEqual({ poster: false, anim: false })
    expect(mocks.updateMany).not.toHaveBeenCalled()
  })

  test('材料が何も無くても、いまある絵の内訳は返す', async () => {
    mocks.row = { poster: true, anim: true }

    expect(await fill({ videoThumb: null, videoFrames: [] })).toEqual({ poster: true, anim: true })
  })
})
