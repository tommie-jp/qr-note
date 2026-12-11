// x.com の画像でブラウザの右クリックメニューを出す (docs/137 §3-4)。
//
// X は画像の contextmenu を自分で受けて preventDefault し、独自のメニュー
// (「画像リンクをコピー」「写真をポスト」) を出す。するとブラウザのメニューが出ず、
// 拡張の「QR-Note へ投稿する」も出ない (2026-12-12、利用者の Chrome で確認)。
//
// ページのどの受け手よりも先に走る window の捕捉段で、画像の上の右クリックだけ
// 伝播を止める。X の受け手に届かないので preventDefault もされず、ブラウザの
// メニューが出る。画像以外 (本文・リンク) の右クリックには触らない。
// document_start で入れるので、X のスクリプトより先に受け手を付けられる

window.addEventListener(
  'contextmenu',
  (event) => {
    if (event.target instanceof HTMLImageElement) {
      event.stopImmediatePropagation()
    }
  },
  { capture: true },
)
