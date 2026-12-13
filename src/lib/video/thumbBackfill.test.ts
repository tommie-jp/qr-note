import { expect, test, vi } from 'vitest'
import {
  createThumbBackfiller,
  MAX_PER_LOAD,
  type ThumbBackfillDeps,
  ATTEMPTS_STORAGE_KEY,
  MAX_ATTEMPTS,
} from './thumbBackfill'
import type { RemoteVideoThumbs } from './videoPoster'

// 後からのサムネ作り (docs/72 §後から作る) の段取りを固定する — 1 本ずつ・
// 同じ動画は 1 度・本数の上限・作れなかった動画の控え。動画のデコードと送信は
// 差し替える

const VIDEO_A = '2232f915-45fe-4121-836f-0fa6bbd9c4dc.mp4'
const VIDEO_B = '0421547b-ee29-4613-a6d4-da0f41f94054.mp4'

const SOME_THUMBS: RemoteVideoThumbs = {
  poster: new Blob(['poster']),
  frames: [new Blob(['1']), new Blob(['2']), new Blob(['3'])],
  conclusive: true,
}

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value)
    },
    attempts: (): Record<string, number> =>
      JSON.parse(values.get(ATTEMPTS_STORAGE_KEY) ?? '{}'),
  }
}

// attempts … 既定の控え (storage を差し替えないとき) に残った回数
function fakeDeps(overrides: Partial<ThumbBackfillDeps> = {}) {
  const storage = memoryStorage()
  const deps: ThumbBackfillDeps = {
    canRead: vi.fn(async () => true),
    makeThumbs: vi.fn(async () => SOME_THUMBS),
    post: vi.fn(async () => ({ poster: true, anim: true }) as const),
    storage,
    ...overrides,
  }
  return { ...deps, attempts: storage.attempts }
}

test('動画の URL からサムネを作って送り、付いた絵の内訳を返す', async () => {
  const deps = fakeDeps()

  const result = await createThumbBackfiller(deps).request(VIDEO_A)

  expect(deps.makeThumbs).toHaveBeenCalledWith(`/api/images/${VIDEO_A}`)
  expect(deps.post).toHaveBeenCalledWith(VIDEO_A, SOME_THUMBS)
  expect(result).toEqual({ poster: true, anim: true })
})

test('同じ動画は何度頼まれても 1 度しか作らない', async () => {
  const deps = fakeDeps()
  const backfiller = createThumbBackfiller(deps)

  const [first, second] = await Promise.all([
    backfiller.request(VIDEO_A),
    backfiller.request(VIDEO_A),
  ])

  expect(deps.makeThumbs).toHaveBeenCalledTimes(1)
  expect(second).toEqual(first)
})

test('1 本ずつ進める (前の動画が終わるまで次を読み始めない)', async () => {
  let finishFirst: (thumbs: RemoteVideoThumbs) => void = () => {}
  const makeThumbs = vi
    .fn<ThumbBackfillDeps['makeThumbs']>()
    .mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)))
    .mockResolvedValue(SOME_THUMBS)
  const backfiller = createThumbBackfiller(fakeDeps({ makeThumbs }))

  const first = backfiller.request(VIDEO_A)
  const second = backfiller.request(VIDEO_B)
  await vi.waitFor(() => expect(makeThumbs).toHaveBeenCalledTimes(1))
  await Promise.resolve()
  expect(makeThumbs).toHaveBeenCalledTimes(1)

  finishFirst(SOME_THUMBS)
  await Promise.all([first, second])
  expect(makeThumbs).toHaveBeenCalledTimes(2)
})

test('1 回の読み込みで作るのは上限の本数まで', async () => {
  const deps = fakeDeps()
  const backfiller = createThumbBackfiller(deps)
  const names = Array.from({ length: MAX_PER_LOAD + 1 }, (_, index) => `video${index}.mp4`)

  const results = await Promise.all(names.map((name) => backfiller.request(name)))

  expect(deps.makeThumbs).toHaveBeenCalledTimes(MAX_PER_LOAD)
  expect(results.at(-1)).toBeNull()
  // 上限で見送った動画は控えない (次の読み込みで続きから進む)
  expect(deps.attempts()).toEqual({})
})

test('動くサムネまで揃わなかった動画は控え、次からは読みに行かない', async () => {
  const deps = fakeDeps({ post: vi.fn(async () => ({ poster: true, anim: false }) as const) })

  const result = await createThumbBackfiller(deps).request(VIDEO_A)
  // ページを読み直した (控えだけが残る)
  const again = await createThumbBackfiller(deps).request(VIDEO_A)

  // poster は付いたので、内訳は返す
  expect(result).toEqual({ poster: true, anim: false })
  expect(deps.attempts()).toEqual({ [VIDEO_A]: MAX_ATTEMPTS })
  expect(again).toBeNull()
  expect(deps.makeThumbs).toHaveBeenCalledTimes(1)
})

test('何も付かなければ null を返す', async () => {
  const deps = fakeDeps({ post: vi.fn(async () => ({ poster: false, anim: false }) as const) })

  expect(await createThumbBackfiller(deps).request(VIDEO_A)).toBeNull()
  expect(deps.attempts()).toEqual({ [VIDEO_A]: MAX_ATTEMPTS })
})

test('絵が 1 枚も取れなければ送らずに控える (デコードできない動画)', async () => {
  const deps = fakeDeps({ makeThumbs: vi.fn(async () => ({ poster: null, frames: [], conclusive: true })) })

  expect(await createThumbBackfiller(deps).request(VIDEO_A)).toBeNull()
  expect(deps.post).not.toHaveBeenCalled()
  expect(deps.attempts()).toEqual({ [VIDEO_A]: MAX_ATTEMPTS })
})

test('断られた (未ログインなど) 動画は控える', async () => {
  const deps = fakeDeps({ post: vi.fn(async () => 'rejected' as const) })

  expect(await createThumbBackfiller(deps).request(VIDEO_A)).toBeNull()
  expect(deps.attempts()).toEqual({ [VIDEO_A]: MAX_ATTEMPTS })
})

test('通信の失敗は控えない (次の読み込みでもう一度試す)', async () => {
  const deps = fakeDeps({ post: vi.fn(async () => 'retry' as const) })

  expect(await createThumbBackfiller(deps).request(VIDEO_A)).toBeNull()
  expect(deps.attempts()).toEqual({})
})

test('デコードが投げても落ちず、後ろの動画は進む', async () => {
  const makeThumbs = vi
    .fn<ThumbBackfillDeps['makeThumbs']>()
    .mockRejectedValueOnce(new Error('decode'))
    .mockResolvedValue(SOME_THUMBS)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const backfiller = createThumbBackfiller(fakeDeps({ makeThumbs }))

  const [first, second] = await Promise.all([
    backfiller.request(VIDEO_A),
    backfiller.request(VIDEO_B),
  ])

  expect(first).toBeNull()
  expect(second).toEqual({ poster: true, anim: true })
  warn.mockRestore()
})

test('localStorage が使えなくても動く', async () => {
  const deps = fakeDeps({ storage: null })

  expect(await createThumbBackfiller(deps).request(VIDEO_A)).toEqual({
    poster: true,
    anim: true,
  })
})

test('壊れた控えは無いものとして扱う', async () => {
  const storage = memoryStorage({ [ATTEMPTS_STORAGE_KEY]: '{oops' })
  const deps = fakeDeps({ storage })

  expect(await createThumbBackfiller(deps).request(VIDEO_A)).not.toBeNull()
})

test('動画が読めない (圏外・ログイン切れ) ときはデコードせず、数えもしない', async () => {
  const deps = fakeDeps({ canRead: vi.fn(async () => false) })

  expect(await createThumbBackfiller(deps).request(VIDEO_A)).toBeNull()
  expect(deps.makeThumbs).not.toHaveBeenCalled()
  expect(deps.attempts()).toEqual({})
})

test('時間切れが混じった結果は 1 回ぶんだけ数え、上限の回数までは試し直す', async () => {
  const slow = { poster: null, frames: [], conclusive: false }
  const deps = fakeDeps({ makeThumbs: vi.fn(async () => slow) })

  // ページを読み直すたびに 1 度ずつ試す
  for (let load = 0; load < MAX_ATTEMPTS + 1; load += 1) {
    await createThumbBackfiller(deps).request(VIDEO_A)
  }

  expect(deps.makeThumbs).toHaveBeenCalledTimes(MAX_ATTEMPTS)
  expect(deps.attempts()).toEqual({ [VIDEO_A]: MAX_ATTEMPTS })
})

test('コマ集めが途中で切れて動くサムネにならなかった動画は、次の読み込みで試し直す', async () => {
  const cut = { ...SOME_THUMBS, conclusive: false }
  const deps = fakeDeps({
    makeThumbs: vi.fn(async () => cut),
    post: vi.fn(async () => ({ poster: true, anim: false }) as const),
  })

  await createThumbBackfiller(deps).request(VIDEO_A)
  await createThumbBackfiller(deps).request(VIDEO_A)

  expect(deps.makeThumbs).toHaveBeenCalledTimes(2)
  expect(deps.attempts()).toEqual({ [VIDEO_A]: 2 })
})
