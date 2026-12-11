// 画像・動画の右クリックに QR-Note への投稿を足し、押されたら QR-Note の
// /api/clip に送る (docs/137 §2・§3・§3-5)。
//
//   画像       … 拡張が画像を取って送る
//   X の動画   … 投稿の URL と何本目かだけを送り、保存ならサーバが X から mp4 を取る
//                (X の動画は blob: で流し込まれていて拡張からは読めない)
import { clipSourceUrl, fetchableImageUrl, originalImageUrl, xVideoTarget } from './sourceUrl.js'
import { showToast } from './toast.js'

const MENU_IMAGE = 'qr-note-clip'
const MENU_VIDEO_SAVE = 'qr-note-clip-video-save'
const MENU_VIDEO_LINK = 'qr-note-clip-video-link'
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
const WAIT = { tone: 'info', hideMs: 0 }

// 動画のメニューは 2 つ (保存する・URL だけ)。同じ拡張の項目が 2 つ以上出るときは、
// Chrome が拡張の名前の下にまとめる
chrome.runtime.onInstalled.addListener(() => {
  // 更新 (再読み込み) でも呼ばれる。同じ id を作り直すとエラーになるので先に消す
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_IMAGE, title: 'QR-Note へ投稿する', contexts: ['image'] })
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
  })
})

const HANDLERS = {
  [MENU_IMAGE]: clipImage,
  [MENU_VIDEO_SAVE]: (info, tab) => clipXVideo(info, tab, 'save'),
  [MENU_VIDEO_LINK]: (info, tab) => clipXVideo(info, tab, 'link'),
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

// ページに出した知らせ (toast.js) が押されたとき。送り手は拡張自身の script だけ
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id === chrome.runtime.id && message?.type === 'qr-note:toast-action') {
    runAction(message.action, message.url)
  }
})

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
  if (!fetchableImageUrl(imageUrl)) {
    notify(tab, 'この画像は投稿できません', 'http / https の画像だけを扱います')
    return
  }
  const image = await fetchImage(imageUrl)
  if (image === null) {
    notify(tab, '画像を取得できませんでした', imageUrl)
    return
  }
  const form = newForm(tab, clipSourceUrl({ linkUrl: info.linkUrl, pageUrl: info.pageUrl ?? tab?.url }))
  form.append('file', image, 'clip')
  await send(tab, baseUrl, form)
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

async function clipXVideo(info, tab, mode) {
  const baseUrl = await loadBaseUrl(tab)
  if (baseUrl === null) {
    return
  }
  const lastVideo = tab?.id === undefined ? null : await askLastVideo(tab, info.frameId ?? 0)
  const target = xVideoTarget(lastVideo, info.pageUrl ?? tab?.url)
  if (target === null) {
    notify(tab, 'この動画は投稿できません', 'x.com の投稿の動画だけを扱います')
    return
  }
  const waiting =
    mode === 'save' ? await notify(tab, '動画を保存しています…', 'X から取ってくるので少し待ちます', WAIT) : null
  const form = newForm(tab, target.postUrl)
  form.append('xVideo', target.videoUrl)
  form.append('videoMode', mode)
  try {
    await send(tab, baseUrl, form)
  } finally {
    // 結果が出たら、待っている旨の OS の通知は要らない (ページの知らせは結果で置き換わる)
    if (waiting !== null) {
      chrome.notifications.clear(waiting)
    }
  }
}

// 画像は利用者の Cookie を付けずに取る。ページが指した URL へ、拡張が本人として
// 取りに行かないようにする (docs/137 §4-3)
async function fetchImage(imageUrl) {
  try {
    const response = await fetch(imageUrl, { credentials: 'omit' })
    return response.ok ? await response.blob() : null
  } catch (error) {
    console.warn('画像の取得に失敗しました', imageUrl, error)
    return null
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
    const tooLarge = response.status === 413 ? '画像が大きすぎます (最大 10MB)' : null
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
