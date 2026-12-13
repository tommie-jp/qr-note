// サムネの無い動画に、一覧を開いたブラウザが後からサムネを作って付ける
// (docs/72-動画アニメサムネ計画.md §8)。
//
// 動画をデコードできるのはブラウザだけ (サーバに ffmpeg を持ち込まない。
// videoPoster.ts の冒頭)。アップロードの時に作れなかった動画 — 右クリック投稿
// (docs/137) でサーバが取ってきた動画・動くサムネの実装より前の動画 — は、
// 一覧のサムネが取れなかった時にここへ来る (components/video/useVideoThumb.ts)。
//
// 守ること:
//   - **1 本ずつ**。動画のデコードは重く、同時に走らせると一覧が固まる
//   - **ページを読み込んでから MAX_PER_LOAD 本まで**。動画を回線越しに読むので、
//     サムネの無い動画が並ぶ一覧を開いただけで通信量が跳ねないようにする。
//     数えるのはページの読み込み (PWA ならアプリの起動) ごとで、画面の遷移では
//     戻らない。残りは次の読み込みで続きから進む
//   - **作れなかった動画は端末に控え、試すのをやめる**。この端末がデコード
//     できない動画 (iPhone の HEVC を Chrome で見る等) を、開くたびに読み直さない。
//     控えは端末ごと — 別の端末なら作れることがある
//   - **「読めなかった」を「作れない」と取り違えない**。サムネの <img> は圏外・
//     ログイン切れ・サーバの不調でも落ちる。動画が読めるかを先に確かめ、
//     時間切れが混じった結果は MAX_ATTEMPTS 回まで試し直す
//
// **sharp を引き込まないこと** (videoPoster.ts と同じ。クライアントの束に入る)。

import {
  VIDEO_FRAMES_FIELD,
  VIDEO_THUMB_FIELD,
} from '@/lib/uploads/videoThumbFields'
import { makeVideoThumbsFromUrl, type RemoteVideoThumbs } from './videoPoster'

// 付け足した後に、その動画がどのサムネを持っているか (サーバの応答)
export interface ThumbBackfillResult {
  readonly poster: boolean
  readonly anim: boolean
}

// ページを読み込んでから作る本数の上限
export const MAX_PER_LOAD = 10

// 1 本の動画を、この端末で試す回数の上限。はっきり作れないと判った動画は
// 1 度でここまで数える
export const MAX_ATTEMPTS = 3

// 動画ごとの試した回数の控え (localStorage)。{ 保存名: 回数 }
export const ATTEMPTS_STORAGE_KEY = 'qr-note:video-thumb-backfill-attempts'
// 控える件数の上限。古い順に捨てる (捨てられた動画は、また試される)
export const MAX_REMEMBERED = 500

const IMAGE_PATH_PREFIX = '/api/images/'

// 送った結果。retry は「今回は判らなかった」(通信の失敗・サーバの不調) で、
// 数えずに次の読み込みでもう一度試す
type PostOutcome = ThumbBackfillResult | 'rejected' | 'retry'

// 手足。テストで差し替える
export interface ThumbBackfillDeps {
  // 動画がいま読めるか (圏外・ログイン切れ・サーバの不調なら false)
  canRead: (url: string) => Promise<boolean>
  makeThumbs: (url: string) => Promise<RemoteVideoThumbs>
  post: (name: string, thumbs: RemoteVideoThumbs) => Promise<PostOutcome>
  storage: Pick<Storage, 'getItem' | 'setItem'> | null
}

type Attempts = Readonly<Record<string, number>>

function readAttempts(storage: ThumbBackfillDeps['storage']): Attempts {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(ATTEMPTS_STORAGE_KEY) ?? '{}')
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {}
    }
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, number] => typeof entry[1] === 'number',
      ),
    )
  } catch {
    // 壊れた控え・localStorage が使えない (プライベートブラウズ)。無いものとして進む
    return {}
  }
}

// 試した回数を足す。giveUp なら上限まで一気に数える (もう試さない)
function countAttempt(
  storage: ThumbBackfillDeps['storage'],
  name: string,
  giveUp: boolean,
): void {
  try {
    const { [name]: before = 0, ...others } = readAttempts(storage)
    const count = giveUp ? MAX_ATTEMPTS : before + 1
    // 数えた動画を末尾へ置き直し、古い順に捨てる
    const kept = [...Object.entries(others), [name, count] as const].slice(-MAX_REMEMBERED)
    storage?.setItem(ATTEMPTS_STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)))
  } catch {
    // 書けない (容量・プライベートブラウズ)。控えが無いだけで、次も試すことになる
  }
}

// 本体を読まずに、動画が配られる状態かだけを見る (配信の HEAD は長さしか引かない)
async function canReadVideo(url: string): Promise<boolean> {
  try {
    return (await fetch(url, { method: 'HEAD' })).ok
  } catch {
    return false
  }
}

async function postThumbs(name: string, thumbs: RemoteVideoThumbs): Promise<PostOutcome> {
  const form = new FormData()
  if (thumbs.poster) {
    form.set(VIDEO_THUMB_FIELD, thumbs.poster, 'poster.jpg')
  }
  // 並び順がそのままコマ送りの順になる (uploadImageXhr.ts と同じ)
  for (const [index, frame] of thumbs.frames.entries()) {
    form.append(VIDEO_FRAMES_FIELD, frame, `frame${index}.jpg`)
  }
  try {
    const response = await fetch(`${IMAGE_PATH_PREFIX}${name}/thumbs`, {
      method: 'POST',
      body: form,
    })
    if (response.status >= 500) {
      return 'retry'
    }
    if (!response.ok) {
      // 未ログイン・デモ・行が無いなど。何度送っても同じ
      return 'rejected'
    }
    const body = (await response.json()) as { data?: Partial<ThumbBackfillResult> }
    return { poster: body.data?.poster === true, anim: body.data?.anim === true }
  } catch {
    return 'retry'
  }
}

function browserDeps(): ThumbBackfillDeps {
  return {
    canRead: canReadVideo,
    makeThumbs: makeVideoThumbsFromUrl,
    post: postThumbs,
    storage: typeof localStorage === 'undefined' ? null : localStorage,
  }
}

export interface ThumbBackfiller {
  // name の動画のサムネを作って付ける。返すのは**いまサーバにある絵**の内訳で、
  // 何も無い・判らなかったときは null。同じ name はページの読み込みごとに
  // 1 度しか作らない
  request: (name: string) => Promise<ThumbBackfillResult | null>
}

// 1 本ぶん
async function backfillOne(
  name: string,
  deps: ThumbBackfillDeps,
): Promise<ThumbBackfillResult | null> {
  const url = `${IMAGE_PATH_PREFIX}${name}`
  if (!(await deps.canRead(url))) {
    // 動画のせいではない。数えずに、次の読み込みでもう一度試す
    return null
  }
  const thumbs = await deps.makeThumbs(url)
  if (thumbs.poster === null && thumbs.frames.length === 0) {
    // 1 枚も描けなかった。送る物が無い (空の multipart はサーバが読めない)
    countAttempt(deps.storage, name, thumbs.conclusive)
    return null
  }
  const outcome = await deps.post(name, thumbs)
  if (outcome === 'retry') {
    return null
  }
  if (outcome === 'rejected') {
    countAttempt(deps.storage, name, true)
    return null
  }
  if (!outcome.anim) {
    // 動くサムネまで揃わなかった。短すぎる動画などはっきりした理由なら、もう試さない
    countAttempt(deps.storage, name, thumbs.conclusive)
  }
  return outcome.poster || outcome.anim ? outcome : null
}

export function createThumbBackfiller(
  deps: ThumbBackfillDeps = browserDeps(),
): ThumbBackfiller {
  const requested = new Map<string, Promise<ThumbBackfillResult | null>>()
  // 直列に並べる鎖。前の 1 本が終わってから次を始める
  let tail: Promise<unknown> = Promise.resolve()
  let started = 0

  const run = async (name: string): Promise<ThumbBackfillResult | null> => {
    const attempts = readAttempts(deps.storage)[name] ?? 0
    if (started >= MAX_PER_LOAD || attempts >= MAX_ATTEMPTS) {
      return null
    }
    started += 1
    try {
      return await backfillOne(name, deps)
    } catch (error) {
      // サムネは派生物。作れなくても画面は静止サムネ・アイコンで成り立つ
      console.warn(`動画のサムネを後から作れませんでした (${name})`, error)
      return null
    }
  }

  return {
    request: (name) => {
      const known = requested.get(name)
      if (known) {
        return known
      }
      const next = tail.then(() => run(name))
      tail = next
      requested.set(name, next)
      return next
    },
  }
}

// ページに 1 つ (本数の上限と「1 本ずつ」をページ全体で数える)
let shared: ThumbBackfiller | null = null

export function requestThumbBackfill(name: string): Promise<ThumbBackfillResult | null> {
  shared ??= createThumbBackfiller()
  return shared.request(name)
}
