// x.com の画像・動画でブラウザの右クリックメニューを出す (docs/137 §3-4・§3-5)。
//
// X は画像・動画の contextmenu を自分で受けて preventDefault し、独自のメニュー
// (「画像リンクをコピー」「動画のアドレスをコピー」など) を出す。するとブラウザの
// メニューが出ず、拡張の項目も出ない (2026-12-12、利用者の Chrome で確認)。
//
// ページのどの受け手よりも先に走る window の捕捉段で、画像・動画の上の右クリック
// だけ伝播を止める。X の受け手に届かないので preventDefault もされず、ブラウザの
// メニューが出る。画像・動画以外 (本文・リンク) の右クリックには触らない。
// document_start で入れるので、X のスクリプトより先に受け手を付けられる。
//
// content script はモジュールにできないので、素のスクリプトとして書く。

;(() => {
  const PLAYER_SELECTOR = '[data-testid="videoPlayer"]'
  const STATUS_LINK_SELECTOR = 'a[href*="/status/"] time'
  // 重なりを剥がす回数の上限 (動画の上の層はふつう 2〜3 枚)
  const MAX_PEEL = 12
  // 剥がした層を戻す保険。contextmenu が来なかった (左ボタンに変えた等) ときも戻す
  const RESTORE_AFTER_MS = 1500

  // 最後に右クリックした動画の投稿 (拡張の本体が問い合わせる)
  let lastVideo = null
  let peeled = []
  let restoreTimer = 0

  // 動画の枠。X の枠 (data-testid) が見つからなければ、当たった <video> そのもの
  function playerOf(target) {
    if (!(target instanceof Element)) {
      return null
    }
    return target.closest(PLAYER_SELECTOR) ?? (target instanceof HTMLVideoElement ? target : null)
  }

  // 右クリックした動画の投稿の URL と、投稿の中で何本目の動画か (1 から)
  function describeVideo(player) {
    const article = player.closest('article')
    const link = article?.querySelector(STATUS_LINK_SELECTOR)?.closest('a')
    const players = article ? [...article.querySelectorAll(PLAYER_SELECTOR)] : [player]
    return {
      postUrl: link?.href ?? location.href,
      index: Math.max(1, players.indexOf(player) + 1),
    }
  }

  function restore() {
    clearTimeout(restoreTimer)
    for (const { element, value } of peeled) {
      element.style.pointerEvents = value
    }
    peeled = []
  }

  // 動画の上に重なった層を、当たり判定から一時的に外す。外さないと右クリックが
  // 層に当たり、ブラウザのメニューが「動画」ではなく「ページ」のメニューになる
  // (拡張の項目は動画のメニューにしか出ない)
  function peelOverlays(event, player) {
    const video = player.querySelector('video')
    if (video === null) {
      return
    }
    for (let i = 0; i < MAX_PEEL; i++) {
      const hit = document.elementFromPoint(event.clientX, event.clientY)
      if (hit === null || hit === video || !player.contains(hit) || hit.contains(video)) {
        break
      }
      peeled.push({ element: hit, value: hit.style.pointerEvents })
      hit.style.pointerEvents = 'none'
    }
    restoreTimer = setTimeout(restore, RESTORE_AFTER_MS)
  }

  window.addEventListener(
    'pointerdown',
    (event) => {
      restore()
      const player = event.button === 2 ? playerOf(event.target) : null
      if (player !== null) {
        peelOverlays(event, player)
      }
    },
    { capture: true },
  )

  window.addEventListener(
    'contextmenu',
    (event) => {
      // 知らせを右クリックの近くに出すための控え (contextPoint.js と同じ。ここで伝播を
      // 止めると、あちらの受け手まで届かないことがある)
      globalThis.qrNoteContextPoint = { x: event.clientX, y: event.clientY, at: Date.now() }
      const player = playerOf(event.target)
      if (player !== null) {
        lastVideo = describeVideo(player)
        event.stopImmediatePropagation()
      } else if (event.target instanceof HTMLImageElement) {
        event.stopImmediatePropagation()
      }
      // メニューが開いた後で戻す (ここで戻すと、Windows では開く前に当たり直す)
      setTimeout(restore, 0)
    },
    { capture: true },
  )

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'qr-note:last-video') {
      sendResponse(lastVideo)
    }
  })
})()
