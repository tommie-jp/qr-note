// 右クリックした位置を控える。投稿の知らせ (toast.js) をその近くに出すため (docs/137 §3-3)。
//
// 控え先は拡張の隔離された世界のグローバル。toast.js も同じ世界で走るので読める
// (ページの JS からは見えない)。座標は画面 (viewport) の座標で、上のフレームだけで取る。
// x.com では xContextMenu.js が捕捉段で伝播を止めることがあるので、あちらでも同じく控える。
;(() => {
  window.addEventListener(
    'contextmenu',
    (event) => {
      globalThis.qrNoteContextPoint = { x: event.clientX, y: event.clientY, at: Date.now() }
    },
    { capture: true, passive: true },
  )
})()
