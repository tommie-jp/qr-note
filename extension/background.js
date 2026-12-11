// 画像の右クリックに「QR-Note へ投稿する」を足し、押されたら画像を取って
// QR-Note の /api/clip に送る (docs/137 §2・§3)。
import { clipSourceUrl, fetchableImageUrl, originalImageUrl } from './sourceUrl.js'

const MENU_ID = 'qr-note-clip'
const CLIP_PATH = '/api/clip'
const ICON = 'icon.png'

// 通知を押したときの動き。service worker は止まって起き直すので、覚えておく
// 代わりに通知の id に書き込む (`<時刻>|<動き>|<URL>`)
const ACTION_OPEN = 'open'
const ACTION_OPTIONS = 'options'
const ACTION_NONE = 'none'

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: 'QR-Note へ投稿する',
    contexts: ['image'],
  })
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID) {
    return
  }
  clip(info, tab).catch((error) => {
    console.error('投稿の途中で止まりました', error)
    notify('投稿できませんでした', String(error?.message ?? error))
  })
})

chrome.notifications.onClicked.addListener((notificationId) => {
  const [, action, url] = notificationId.split('|')
  if (action === ACTION_OPEN && url) {
    chrome.tabs.create({ url })
  } else if (action === ACTION_OPTIONS) {
    chrome.runtime.openOptionsPage()
  }
  chrome.notifications.clear(notificationId)
})

async function clip(info, tab) {
  const { baseUrl } = await chrome.storage.local.get('baseUrl')
  if (!baseUrl) {
    notify('設定が必要です', '押すと設定画面を開きます。QR-Note の URL を入れてください', {
      action: ACTION_OPTIONS,
    })
    return
  }
  const imageUrl = originalImageUrl(info.srcUrl)
  if (!fetchableImageUrl(imageUrl)) {
    notify('この画像は投稿できません', 'http / https の画像だけを扱います')
    return
  }
  const image = await fetchImage(imageUrl)
  if (image === null) {
    notify('画像を取得できませんでした', imageUrl)
    return
  }
  const form = new FormData()
  form.append('file', image, 'clip')
  if (tab?.title) {
    form.append('title', tab.title)
  }
  const source = clipSourceUrl({ linkUrl: info.linkUrl, pageUrl: info.pageUrl ?? tab?.url })
  if (source) {
    form.append('source', source)
  }
  await send(baseUrl, form)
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

async function send(baseUrl, form) {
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
    notify('QR-Note に届きません', 'ネットワークと Tailscale を確認してください')
    return
  }
  const body = await response.json().catch(() => null)
  if (response.status === 401) {
    notify('ログインが必要です', '押すと QR-Note を開きます。ログインしてからもう一度', {
      action: ACTION_OPEN,
      url: baseUrl,
    })
    return
  }
  if (!response.ok || !body?.success) {
    notify('投稿できませんでした', body?.error ?? `HTTP ${response.status}`)
    return
  }
  notify('QR-Note に投稿しました', '押すとノートを開きます', {
    action: ACTION_OPEN,
    url: new URL(`/item/${body.data.itemId}`, baseUrl).href,
  })
}

function notify(title, message, { action = ACTION_NONE, url = '' } = {}) {
  chrome.notifications.create(`${Date.now()}|${action}|${url}`, {
    type: 'basic',
    iconUrl: ICON,
    title,
    message,
  })
}
