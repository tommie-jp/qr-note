# QR-Note へ投稿 (Chrome 拡張)

Web ページの画像を右クリックし、「QR-Note へ投稿する」を選ぶとノートになる。
ノートの本文はページの題・画像・出典の URL の 3 つ。x.com の画像は原寸で取り、
出典は投稿の URL にする。設計は [docs/137](../docs/137-Web画像の投稿拡張計画.md)。

対象は PC の Chrome / Edge。ストアには出していない。

## 入れ方

1. `chrome://extensions` (Edge は `edge://extensions`) を開き、「デベロッパー モード」を入にする
2. 「パッケージ化されていない拡張機能を読み込む」で、この `extension/` フォルダを選ぶ
3. 拡張の「詳細」→「拡張機能のオプション」で、QR-Note の URL を入れて保存する
   (https の URL か、手元の確認用の `http://localhost:3000`)
4. オプション画面に出る `CLIP_EXTENSION_ORIGIN=…` の 1 行を QR-Note の `.env` に足し、
   アプリを起動し直す。本番は `compose.yaml` も送り直す
   (`./doDeploy.sh … --send-compose.yml`)。足すまで投稿は 403 で断られる
5. 同じブラウザで QR-Note にログインしておく

拡張 ID は `manifest.json` の `key` で固定してあり、どのフォルダから読み込んでも
`cmilcipeheaiaafkkfgknlhepibiknkd` になる。対の秘密鍵は `~/.config/qr-note/web-clip-extension.pem`
(コミットしない)。要るのは `.crx` に固めるときだけ。

## 失敗したとき

結果は通知で出る。押すと次の画面を開く。

| 通知 | 原因と手当て |
| --- | --- |
| 設定が必要です | QR-Note の URL が未設定。押すとオプション画面 |
| ログインが必要です | 押すと QR-Note を開く。ログインしてからもう一度 |
| QR-Note に届きません | ネットワークか Tailscale が切れている |
| 画像を取得できませんでした | 画像のサイトが拡張からの取得を断った (直リンク禁止など) |
| Web 画像の投稿は有効になっていません | サーバに `CLIP_EXTENSION_ORIGIN` が無い (入れ方の 4) |
| この口は QR-Note の拡張からだけ呼べます | `CLIP_EXTENSION_ORIGIN` の値が拡張 ID と違う |

## x.com の画像の右クリック

X は画像の右クリックを横取りして独自のメニュー (「画像リンクをコピー」「写真をポスト」) を
出すので、そのままではブラウザのメニューも「QR-Note へ投稿する」も出ない。
`xContextMenu.js` が x.com の画像の上でだけ横取りを止め、ブラウザのメニューを出す。
代わりに X の独自メニューは画像の上では出なくなる (同じことはブラウザのメニューの
「画像アドレスをコピー」でできる)。

拡張を更新したら `chrome://extensions` で再読み込みし、x.com のタブも読み込み直す
(開いていたタブには新しいスクリプトが入らない)。

## ファイル

| ファイル | 役目 |
| --- | --- |
| `manifest.json` | 権限・拡張 ID の固定 (`key`) |
| `background.js` | メニューの登録・画像の取得・送信・通知 |
| `sourceUrl.js` | 原寸の画像の URL と出典の URL を決める (テストあり) |
| `baseUrl.js` | 設定した QR-Note の URL の検査 (テストあり) |
| `xContextMenu.js` | x.com で画像の右クリックを X に横取りさせない (下の注) |
| `options.html` / `options.js` | 設定画面 |
| `icon.png` | `public/icon-192.png` の写し |

テストは `npx vitest run extension` (`vitest.config.ts` の対象に入れてある)。
