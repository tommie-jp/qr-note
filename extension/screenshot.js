// 見えている範囲のスクリーンショットを、送れる大きさの画像にする (docs/137 §3-7)。
// chrome.* には触らず、撮る関数を外から受け取る (vitest で確かめるため)。
//
// まず PNG で撮る (文字がにじまない)。大きな画面で上限を超えたら JPEG で撮り直す。
// それでも超えるなら too-large

const JPEG_QUALITY = 90
const FORMATS = [{ format: 'png' }, { format: 'jpeg', quality: JPEG_QUALITY }]

// capture は chrome.tabs.captureVisibleTab の options を受けて data: URL を返す関数、
// toBlob は data: URL を Blob にする関数
export async function captureWithinLimit(capture, toBlob, maxBytes) {
  for (const options of FORMATS) {
    const blob = await toBlob(await capture(options))
    if (blob.size <= maxBytes) {
      return { kind: 'ok', blob }
    }
  }
  return { kind: 'too-large' }
}

// 撮る前に、前の投稿の知らせ (toast.js) を消して描き直しを待つ。残っていると写り込む。
// chrome.scripting.executeScript の func に渡すので、外の変数は使えない
export function clearToastForCapture() {
  const HOST_ID = 'qr-note-clip-toast'
  document.getElementById(HOST_ID)?.remove()
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))
  })
}
