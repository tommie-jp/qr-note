// 設定画面: QR-Note の URL を保存し、サーバに書く Origin を見せる (docs/137 §3-1)
import { normalizeBaseUrl } from './baseUrl.js'

const form = document.getElementById('form')
const input = document.getElementById('baseUrl')
const status = document.getElementById('status')

document.getElementById('envLine').textContent =
  `CLIP_EXTENSION_ORIGIN=${new URL(chrome.runtime.getURL('')).origin}`

chrome.storage.local.get('baseUrl').then(({ baseUrl }) => {
  if (baseUrl) {
    input.value = baseUrl
  }
})

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  const baseUrl = normalizeBaseUrl(input.value)
  if (baseUrl === null) {
    show('https の URL か http://localhost を入れてください', 'error')
    return
  }
  await chrome.storage.local.set({ baseUrl })
  input.value = baseUrl
  show('保存しました', 'ok')
})

function show(message, kind) {
  status.textContent = message
  status.className = kind
}
