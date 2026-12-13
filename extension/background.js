// 画像・動画の右クリックに QR-Note への投稿を足し、押されたら QR-Note の
// /api/clip に送る (docs/137 §2・§3・§3-5)。
//
//   画像         … 拡張が画像を取って送る (GIF・WebP・AVIF なども。形式はサーバが中身で見る)
//   X の動画     … 投稿の URL と何本目かだけを送り、保存ならサーバが X から mp4 を取る
//                  (X の動画は blob: で流し込まれていて拡張からは読めない。GIF も同じ)
//   Web の動画   … <video> の src が http(s) なら、保存は拡張が取って送り、URL だけは
//                  その URL を送る (§3-6)。X でも投稿を突き止められなければこちら
//   画面         … 画像・動画以外の所の右クリック。見えている範囲を撮って画像として送る (§3-7)
import { captureWithinLimit, clearToastForCapture } from './screenshot.js'
import {
  clipSourceUrl,
  fetchableMediaUrl,
  originalImageUrl,
  videoPostable,
  xVideoTarget,
} from './sourceUrl.js'
import { showToast } from './toast.js'

const MENU_IMAGE = 'qr-note-clip'
const MENU_VIDEO_SAVE = 'qr-note-clip-video-save'
const MENU_VIDEO_LINK = 'qr-note-clip-video-link'
const MENU_SCREENSHOT = 'qr-note-clip-screenshot'
const CLIP_PATH = '/api/clip'
const ICON = 'icon.png'

// 通知を押したときの動き。service worker は止まって起き直すので、覚えておく
// 代わりに通知の id に書き込む (`<時刻>|<動き>|<URL>`)
const ACTION_OPEN = 'open'
const ACTION_OPTIONS = 'options'
const ACTION_NONE = 'none'
// 成功の知らせはこの時間で消す。失敗の知らせは読んで手当てするまで (× で閉じるまで) 残す
const SUCCESS_NOTICE_MS = 4000
const OK = { tone: 'ok', hideMs: SUCCESS_NOTICE_MS }
// サーバの上限と揃える (lib/uploads/limits.ts の MAX_IMAGE_BYTES・MAX_VIDEO_BYTES)。
// 送る前に見て、大きすぎる物を取り切ったり送ったりしない
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const MAX_VIDEO_BYTES = 30 * 1024 * 1024
// 画像・動画の取得を打ち切る時間。少しずつ返すサーバで「保存しています…」が残り続けない
// ように (読み切るまでの全体に掛かる。fetch の signal は本文の読み取りも止める)
const FETCH_TIMEOUT_MS = 60_000
const WAIT = { tone: 'info', hideMs: 0 }

// 動画のメニューは 2 つ (保存する・URL だけ)。同じ拡張の項目が 2 つ以上出るときは、
// Chrome が拡張の名前の下にまとめる
chrome.runtime.onInstalled.addListener(() => {
  // 更新 (再読み込み) でも呼ばれる。同じ id を作り直すとエラーになるので先に消す
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_IMAGE, title: 'この画像を QR-Note へ投稿する', contexts: ['image'] })
    chrome.contextMenus.create({
      id: MENU_VIDEO_SAVE,
      title: '動画を保存して QR-Note へ投稿する',
      contexts: ['video'],
    })
    chrome.contextMenus.create({
      id: MENU_VIDEO_LINK,
      title: '動画の URL だけ QR-Note へ投稿する',
      contexts: ['video'],
    })
    // 画像の上では出さない (本体を投稿する項目がある)。動画の上では出す: 動画の 1 コマを
    // 静止画で残せるし、ライブ配信のように動画として投稿できない所でも使える (§3-8)
    chrome.contextMenus.create({
      id: MENU_SCREENSHOT,
      title: 'スクリーンショットを QR-Note へ投稿する',
      contexts: ['page', 'frame', 'selection', 'link', 'video'],
    })
  })
})

const HANDLERS = {
  [MENU_IMAGE]: clipImage,
  [MENU_VIDEO_SAVE]: (info, tab) => clipVideo(info, tab, 'save'),
  [MENU_VIDEO_LINK]: (info, tab) => clipVideo(info, tab, 'link'),
  [MENU_SCREENSHOT]: clipScreenshot,
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const handler = HANDLERS[info.menuItemId]
  if (handler === undefined) {
    return
  }
  handler(info, tab).catch((error) => {
    console.error('投稿の途中で止まりました', error)
    notify(tab, '投稿できませんでした', String(error?.message ?? error))
  })
})

function runAction(action, url) {
  if (action === ACTION_OPEN && /^https?:\/\//.test(url ?? '')) {
    chrome.tabs.create({ url })
  } else if (action === ACTION_OPTIONS) {
    chrome.runtime.openOptionsPage()
  }
}

// 送り手は拡張自身の script だけ
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id) {
    return
  }
  if (message?.type === 'qr-note:toast-action') {
    // ページに出した知らせ (toast.js) が押されたとき
    runAction(message.action, message.url)
  } else if (message?.type === 'qr-note:video-menu') {
    // 右クリックのボタンが押されたとき (videoMenu.js)。メニューが開く前に出し入れする
    showVideoMenus(videoPostable(message.video, sender.tab?.url))
  }
})

// 投稿できない動画 (ライブ配信・blob:) の上では動画の項目を出さない (§3-8)
function showVideoMenus(visible) {
  for (const id of [MENU_VIDEO_SAVE, MENU_VIDEO_LINK]) {
    chrome.contextMenus.update(id, { visible }, () => void chrome.runtime.lastError)
  }
}

// 隠したまま別のタブへ移ると、content script の入っていないタブ (拡張を入れる前から
// 開いていた等) で隠れたままになる。タブを替えたら出す側に戻す
chrome.tabs.onActivated.addListener(() => showVideoMenus(true))

chrome.notifications.onClicked.addListener((notificationId) => {
  const [, action, url] = notificationId.split('|')
  runAction(action, url)
  chrome.notifications.clear(notificationId)
})

// 送り先。未設定なら設定画面へ案内して null
async function loadBaseUrl(tab) {
  const { baseUrl } = await chrome.storage.local.get('baseUrl')
  if (!baseUrl) {
    notify(tab, '設定が必要です', '押すと設定画面を開きます。QR-Note の URL を入れてください', {
      action: ACTION_OPTIONS,
    })
    return null
  }
  return baseUrl
}

function newForm(tab, source) {
  const form = new FormData()
  if (tab?.title) {
    form.append('title', tab.title)
  }
  if (source) {
    form.append('source', source)
  }
  return form
}

async function clipImage(info, tab) {
  const baseUrl = await loadBaseUrl(tab)
  if (baseUrl === null) {
    return
  }
  const imageUrl = originalImageUrl(info.srcUrl)
  if (!fetchableMediaUrl(imageUrl)) {
    notify(tab, 'この画像は投稿できません', 'http / https の画像だけを扱います')
    return
  }
  const image = await fetchMedia(imageUrl, MAX_IMAGE_BYTES)
  if (image.kind !== 'ok') {
    notifyFetchFailure(tab, image, '画像', imageUrl)
    return
  }
  const form = newForm(tab, pageSource(info, tab))
  form.append('file', image.blob, 'clip')
  await send(tab, baseUrl, form)
}

// 見えている範囲を撮って投稿する (§3-7)。メニューを押したタブにだけ activeTab が効く。
// 出典はページの URL (X の投稿の画面なら投稿の URL)。リンクの上で押しても、撮るのは
// 画面なのでリンク先は出典にしない
async function clipScreenshot(info, tab) {
  const baseUrl = await loadBaseUrl(tab)
  if (baseUrl === null) {
    return
  }
  if (tab?.id === undefined) {
    notify(tab, 'この画面は撮れません', 'タブを突き止められませんでした')
    return
  }
  await clearToast(tab)
  let shot
  try {
    shot = await captureWithinLimit(
      (options) => chrome.tabs.captureVisibleTab(tab.windowId, options),
      async (dataUrl) => (await fetch(dataUrl)).blob(),
      MAX_IMAGE_BYTES,
    )
  } catch (error) {
    console.warn('画面を撮れませんでした', error)
    notify(tab, 'この画面は撮れません', String(error?.message ?? error))
    return
  }
  if (shot.kind !== 'ok') {
    const max = MAX_IMAGE_BYTES / 1024 / 1024
    notify(tab, `画面の画像が大きすぎます (最大 ${max}MB)`, 'ウィンドウを小さくしてもう一度')
    return
  }
  const form = newForm(tab, clipSourceUrl({ pageUrl: tab.url ?? info.pageUrl }))
  form.append('file', shot.blob, 'clip')
  await send(tab, baseUrl, form)
}

// 前の知らせが残っていると写り込むので消す。script を入れられないページは知らせも
// 出ていないので、失敗は無視してよい
async function clearToast(tab) {
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: clearToastForCapture })
  } catch {
    // 知らせを出せないページ。消す物が無い
  }
}

function pageSource(info, tab) {
  return clipSourceUrl({ linkUrl: info.linkUrl, pageUrl: info.pageUrl ?? tab?.url })
}

function notifyFetchFailure(tab, result, what, url) {
  if (result.kind === 'too-large') {
    const max = what === '動画' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES
    notify(tab, `${what}が大きすぎます (最大 ${max / 1024 / 1024}MB)`, url)
  } else {
    notify(tab, `${what}を取得できませんでした`, url)
  }
}

// x.com の content script (xContextMenu.js) が右クリックの時に控えた投稿を聞く。
// 入っていないタブ (拡張を入れる前から開いていた等) では答えが無いので null
async function askLastVideo(tab, frameId) {
  try {
    return await chrome.tabs.sendMessage(tab.id, { type: 'qr-note:last-video' }, { frameId })
  } catch {
    return null
  }
}

async function clipVideo(info, tab, mode) {
  const baseUrl = await loadBaseUrl(tab)
  if (baseUrl === null) {
    return
  }
  const lastVideo = tab?.id === undefined ? null : await askLastVideo(tab, info.frameId ?? 0)
  const target = xVideoTarget(lastVideo, info.pageUrl ?? tab?.url)
  if (target !== null) {
    await clipXVideo(tab, baseUrl, target, mode)
  } else {
    await clipWebVideo(info, tab, baseUrl, mode)
  }
}

async function clipXVideo(tab, baseUrl, target, mode) {
  const form = newForm(tab, target.postUrl)
  form.append('xVideo', target.videoUrl)
  form.append('videoMode', mode)
  if (mode === 'link') {
    await send(tab, baseUrl, form)
    return
  }
  await whileWaiting(tab, 'X から取ってくるので少し待ちます', () => send(tab, baseUrl, form))
}

// X 以外の動画 (§3-6)。<video> の src が http(s) のときだけ扱える。blob: や
// MediaSource で流す動画 (YouTube など) はページの中でしか読めない
async function clipWebVideo(info, tab, baseUrl, mode) {
  const videoUrl = info.srcUrl
  if (!fetchableMediaUrl(videoUrl)) {
    notify(tab, 'この動画は投稿できません', 'ページの中だけで再生される動画 (blob:) は取れません')
    return
  }
  const form = newForm(tab, pageSource(info, tab))
  if (mode === 'link') {
    form.append('videoUrl', videoUrl)
    await send(tab, baseUrl, form)
    return
  }
  await whileWaiting(tab, '動画を取ってくるので少し待ちます', async () => {
    const video = await fetchMedia(videoUrl, MAX_VIDEO_BYTES)
    if (video.kind !== 'ok') {
      notifyFetchFailure(tab, video, '動画', videoUrl)
      return
    }
    form.append('file', video.blob, 'clip')
    await send(tab, baseUrl, form)
  })
}

// 「動画を保存しています…」を出して work を待つ。結果の知らせはページでは置き換わるが、
// OS の通知に回ったときは残るので消す
async function whileWaiting(tab, message, work) {
  const waiting = await notify(tab, '動画を保存しています…', message, WAIT)
  try {
    await work()
  } finally {
    if (waiting !== null) {
      chrome.notifications.clear(waiting)
    }
  }
}

// 画像・動画は利用者の Cookie を付けずに取る。ページが指した URL へ、拡張が本人として
// 取りに行かないようにする (docs/137 §4-3)。上限を超えたら読むのをやめる
async function fetchMedia(url, maxBytes) {
  try {
    const response = await fetch(url, {
      credentials: 'omit',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!response.ok || response.body === null) {
      return { kind: 'failed' }
    }
    if (Number(response.headers.get('content-length') ?? 0) > maxBytes) {
      await response.body.cancel().catch(() => {})
      return { kind: 'too-large' }
    }
    const blob = await readBounded(response, maxBytes)
    return blob === null ? { kind: 'too-large' } : { kind: 'ok', blob }
  } catch (error) {
    console.warn('画像・動画の取得に失敗しました', url, error)
    return { kind: 'failed' }
  }
}

async function readBounded(response, maxBytes) {
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      return new Blob(chunks, { type: response.headers.get('content-type') ?? '' })
    }
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
}

async function send(tab, baseUrl, form) {
  let response
  try {
    // QR-Note へはセッション Cookie を付けて送る (docs/137 §5・§7-1)
    response = await fetch(new URL(CLIP_PATH, baseUrl), {
      method: 'POST',
      body: form,
      credentials: 'include',
    })
  } catch (error) {
    console.warn('QR-Note に届きませんでした', error)
    notify(tab, 'QR-Note に届きません', 'ネットワークと Tailscale を確認してください')
    return
  }
  const body = await response.json().catch(() => null)
  if (response.status === 401) {
    notify(tab, 'ログインが必要です', '押すと QR-Note を開きます。ログインしてからもう一度', {
      action: ACTION_OPEN,
      url: baseUrl,
    })
    return
  }
  if (!response.ok || !body?.success) {
    // nginx が手前で断ると本文は HTML で、理由が載らない
    const tooLarge = response.status === 413 ? '大きすぎます (画像は 10MB・動画は 30MB まで)' : null
    notify(tab, '投稿できませんでした', body?.error ?? tooLarge ?? `HTTP ${response.status}`)
    return
  }
  notify(tab, '投稿しました', '押すとノートを開きます', {
    ...OK,
    action: ACTION_OPEN,
    url: new URL(`/item/${body.data.itemId}`, baseUrl).href,
  })
}

// 右クリックしたページの右上に知らせを出す (toast.js)。出せないページ (http のサイト・
// Chrome の画面など) では OS の通知に回す。OS の通知を出したときはその id を返し
// (後で消すため)、ページに出せたときは null
async function notify(tab, title, message, options = {}) {
  const { action = ACTION_NONE, url = '', tone = 'error', hideMs = 0 } = options
  if (tab?.id !== undefined) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: showToast,
        args: [{ title, message, tone, hideMs, action, url }],
      })
      return null
    } catch (error) {
      console.warn('ページに知らせを出せませんでした (OS の通知に回す)', error)
    }
  }
  const id = `${Date.now()}|${action}|${url}`
  chrome.notifications.create(id, { type: 'basic', iconUrl: ICON, title, message })
  if (hideMs > 0) {
    // service worker はイベントの後もしばらく生きているので、数秒の待ちは間に合う
    setTimeout(() => chrome.notifications.clear(id), hideMs)
  }
  return id
}
