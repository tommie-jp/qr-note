// 投稿の結果を、右クリックしたページの右上に出す (docs/137 §3-3)。
//
// OS の通知 (chrome.notifications) は Windows の集中モードや通知の設定で黙って
// 消えるので、拡張がページに直接出す。chrome.scripting.executeScript の func に渡し、
// ページの中 (拡張の隔離された世界) で走る。外の変数は使えないので中で完結させる。
//
// - 同じページに出ている前の知らせは置き換える (「保存しています…」→結果)
// - 見た目は element.style だけで付ける。<style> や style 属性は CSP で止まるサイトがある
// - 文字は textContent で入れる (サーバの文言をそのまま HTML にしない)
export function showToast({ title, message, tone, hideMs, action, url }) {
  const HOST_ID = 'qr-note-clip-toast'
  const COLORS = { ok: '#15803d', error: '#b91c1c', info: '#374151' }
  document.getElementById(HOST_ID)?.remove()

  const host = document.createElement('div')
  host.id = HOST_ID
  const root = host.attachShadow({ mode: 'closed' })
  const box = document.createElement('div')
  Object.assign(box.style, {
    position: 'fixed',
    top: '16px',
    right: '16px',
    zIndex: '2147483647',
    maxWidth: '360px',
    padding: '12px 36px 12px 16px',
    borderRadius: '10px',
    background: COLORS[tone] ?? COLORS.info,
    color: '#fff',
    font: '14px/1.5 system-ui, sans-serif',
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.3)',
    cursor: action === 'none' ? 'default' : 'pointer',
  })
  const heading = document.createElement('div')
  heading.textContent = title
  heading.style.fontWeight = 'bold'
  const body = document.createElement('div')
  body.textContent = message
  body.style.wordBreak = 'break-all'
  const close = document.createElement('button')
  close.textContent = '×'
  close.setAttribute('aria-label', '閉じる')
  Object.assign(close.style, {
    position: 'absolute',
    top: '4px',
    right: '6px',
    border: 'none',
    background: 'transparent',
    color: '#fff',
    font: '18px/1 system-ui, sans-serif',
    cursor: 'pointer',
    padding: '4px',
  })
  box.append(heading, body, close)
  root.append(box)
  document.documentElement.append(host)

  const dismiss = () => host.remove()
  close.addEventListener('click', (event) => {
    event.stopPropagation()
    dismiss()
  })
  if (action !== 'none') {
    box.addEventListener('click', () => {
      // 押したときの動き (ノートを開く・設定を開く) は background が受ける
      chrome.runtime.sendMessage({ type: 'qr-note:toast-action', action, url }).catch(() => {})
      dismiss()
    })
  }
  if (hideMs > 0) {
    setTimeout(dismiss, hideMs)
  }
}
