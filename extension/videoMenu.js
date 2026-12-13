// 右クリックした所の動画が投稿できるかを拡張の本体に知らせる (docs/137 §3-8)。
//
// ライブ配信や YouTube のように、ページの中だけで流れる動画 (blob:) は拡張から取れない。
// 取れない動画の上では「動画を保存して…」「動画の URL だけ…」を出さないように、メニューが
// 開く前 (ボタンを押した時点) に本体へ材料を送り、本体が項目の出し入れを決める。
// 動画が無い所の右クリックでも送る (前の「隠す」が残らないように)。
//
// 上に層が重なっていても拾えるよう、当たった要素ではなく座標の下の <video> を探す。
// content script はモジュールにできないので、素のスクリプトとして書く。全フレームに入れる
;(() => {
  const STATUS_LINK_SELECTOR = 'a[href*="/status/"] time'

  function videoAt(x, y) {
    return document.elementsFromPoint(x, y).find((el) => el instanceof HTMLVideoElement) ?? null
  }

  function report(event) {
    const video = videoAt(event.clientX, event.clientY)
    const link = video?.closest('article')?.querySelector(STATUS_LINK_SELECTOR)?.closest('a')
    const message = {
      type: 'qr-note:video-menu',
      video:
        video === null
          ? null
          : {
              src: video.currentSrc || video.src || '',
              // 終わりの無い動画 (ライブ配信) は長さが Infinity になる
              live: video.duration === Infinity,
              postUrl: link?.href ?? null,
            },
    }
    // 拡張を入れ直した後の古いタブでは送れない (context invalidated)。項目は出たままになる
    try {
      chrome.runtime.sendMessage(message).catch(() => {})
    } catch {
      // 上と同じ
    }
  }

  window.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button === 2) {
        report(event)
      }
    },
    { capture: true, passive: true },
  )
  // キーボードで開いたメニューや、pointerdown を出さない環境の保険
  window.addEventListener('contextmenu', report, { capture: true, passive: true })
})()
