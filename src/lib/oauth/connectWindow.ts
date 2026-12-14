// 接続の受付 (docs/138-MCP対応計画.md §3-7)。DB にも React にも触らない純関数。
//
// **新しい接続 (クライアントの登録と同意) を通すのは、利用者が QR ノートの設定で
// 受付を開いてから 10 分の間だけ。** 普段は閉じている。
//
// 届け先を claude.ai に絞っても、認可コードが利用者本人の Claude に届くとは限らない。
// claude.ai は誰でも使う共有の届け先で、コードは「認可の流れを始めた Claude の
// アカウント」に渡る。他人が自分の Claude にこのサイトの MCP を足し、できた同意の
// URL を利用者に踏ませれば、同意の画面は正規の接続と見分けがつかない。
//
// そこで「自分で接続を足そうとしている」という意思を、Claude の外 (このサイトの
// 設定の画面) で先に示してもらう。受付が閉じていれば登録口が断るので、他人は
// 同意の URL そのものを作れない。受付を開く口は「ログインし直して 10 分以内」
// (auth/stepUp.ts) なので、盗んだセッションでは開けない。
//
// 置き場所は user_settings (prefs/userSettingStore.ts)。登録口と同意の画面は Next の
// 別々の束で動くので、プロセスの記憶には置けない (lib/oauth/connectWindowStore.ts)

// 受付を開いている時間。Claude の設定で URL を入れ、同意の画面で「許可する」を
// 押すまでに足りる長さ。auth/stepUp.ts の「直近のログイン」と同じ 10 分
export const CONNECT_WINDOW_MS = 10 * 60 * 1000

// user_settings の key。値は受付を閉じる時刻 (ISO 8601)。閉じたら空文字
export const CONNECT_WINDOW_KEY = 'oauthConnectUntil'
export const CONNECT_WINDOW_CLOSED = ''

// 断るときの文言。同意の画面・「許可」の口・登録口が同じ案内を出す
export const CONNECT_WINDOW_CLOSED_MESSAGE =
  '接続の受付が閉じています。QR ノートのメニューの「Claude との接続」で受付を開いてから、Claude で接続をやり直してください'

// 受付より前に届いていた登録で同意を求められたときの文言
export const CONNECT_WINDOW_STALE_CLIENT_MESSAGE =
  'この接続の申し込みは、いまの受付を開く前に届いた物です。Claude で接続を足すところからやり直してください'

// その登録が、いまの受付を開いた後に届いた物か (until は受付を閉じる時刻)。
//
// 受付は「誰かの登録を 10 分だけ通す」もので、どの登録かは選べない。使われなかった
// 登録は 1 日残る (store.ts) ので、これを見ないと、前の受付の間に他人が仕込んだ登録の
// URL を、次に受付を開いたときに踏ませて同意を取れる。受付は開いている間は延ばせない
// (connectWindowStore.ts) ので、開いた時刻は閉じる時刻から逆算できる
export function isRegisteredInWindow(registeredAt: Date, until: Date): boolean {
  return registeredAt.getTime() >= until.getTime() - CONNECT_WINDOW_MS
}

// いま受付を開くときに書く値
export function connectWindowValue(now: Date): string {
  return new Date(now.getTime() + CONNECT_WINDOW_MS).toISOString()
}

// 保存してある値から、受付を閉じる時刻を読む。閉じていれば null。
// 読めない値・10 分より先の値は閉じた扱いに倒す (欠落や書き換えが「開いたまま」に
// 倒れてはいけない)
export function readConnectWindow(value: string | null, now: Date): Date | null {
  if (value === null || value === CONNECT_WINDOW_CLOSED) {
    return null
  }
  const until = Date.parse(value)
  if (Number.isNaN(until)) {
    return null
  }
  const left = until - now.getTime()
  return left > 0 && left <= CONNECT_WINDOW_MS ? new Date(until) : null
}
