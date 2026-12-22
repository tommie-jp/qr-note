// ログインなしで開いてよいパス (docs/18-ログイン計画.md)。
//
// かつては nginx / Caddy 側の @pwa_public / `auth_basic off` がこの役目を
// 持っていた。認証をアプリへ移した以上、その一覧もここへ移す。
// エッジとアプリの二か所に散らすと、片方だけ直して穴が開く。
//
// 判定は「一覧に載っているものだけ公開」。前方一致は使わない —
// '/docs' で始まるものを通すと '/docsecret' まで開いてしまう。

import manifest from '@/app/manifest'
import { PUBLIC_AUTH_PATHS } from './paths'
import { LOGIN_PATH, LOGIN_REQUIRED_PATH } from './loginRedirect'
import { OFFLINE_PATH } from '../offline/params'
import { FENCE_MAP_SCRIPT } from '../fenceGui/mapScript'
import { isValidAttachmentName } from '../uploads/names'
import { isLegacyItemNo, isValidItemId } from '../validation'
import { SHORT_ITEM_PREFIX } from '../items/noteNumber'
import { ABOUT_PATH, SECURITY_TXT_PATH, THIRD_PARTY_LICENSES_PATH } from '../projectLinks'
import { CSP_REPORT_PATH } from '../security/csp'
import { isMcpKeyMetadataPath, isMcpKeyPath, OAUTH_SELF_GUARDED_PATHS } from '../oauth/paths'

// PWA: ブラウザは manifest とアイコンを Authorization ヘッダなしで取りに行く。
// 閉じると 401 になり「インストール可能」と判定されない。
// どちらも秘密を含まないので公開してよい。
//
// アイコンは manifest.ts から導出する。手で並べると、アイコンを足したとき
// ここを直し忘れて PWA が黙って壊れる (実際 icon-512.png を書き落とした)。
// manifest が要求するものは必ず取れる、を構造で保証する
function pwaPaths(): Set<string> {
  const iconSrcs = (manifest().icons ?? [])
    .map((icon) => icon.src)
    .filter((src): src is string => typeof src === 'string')

  return new Set([
    '/manifest.webmanifest',
    ...iconSrcs,
    // manifest には載らないが、ブラウザが自分で取りに行くもの。
    // icon.svg はタブの favicon、apple-icon.png は iOS のホーム画面
    // (どちらも app/ 直下の特別ファイルで Next.js が配信する)
    '/icon.svg',
    '/apple-icon.png',
    // Service Worker 本体 (public/sw.js。docs/65-オフライン対応計画.md §5)。
    // 閉じるとログイン案内の HTML が sw.js として返り、登録が
    // 「スクリプトの MIME が違う」で失敗する。中身は静的な JS で秘密を含まない
    '/sw.js',
    // オフラインの画面 (app/offline/page.tsx)。**ノートを 1 件も含まない殻**で、
    // 中身は端末の IndexedDB からしか来ない。開けてある理由は 2 つ:
    //   - 閉じたままだと Service Worker が殻を保存するとき、ログイン案内
    //     (200 で返る) をノートの画面として抱え込む余地が残る
    //   - 圏外ではログインし直せない。セッションが切れても、既に端末にある
    //     ノートは読めるべき
    OFFLINE_PATH,
  ])
}

// 使い方の説明。ノートの中身は出ず、リポジトリの docs/*.md をそのまま
// 表示しているだけなので公開してよい (app/docs/*/page.tsx)
const DOCS_PATHS = new Set(['/docs/search', '/docs/memo'])

// クレジットと第三者ライセンスの一覧 (app/about/page.tsx, .glf.json)。
// ブラウザへ配っている JS・フォント・モデルのライセンス表記と、Yahoo! の
// 規定のクレジットなので、ログインしていない人にも届く必要がある。
// 中身は静的な帰属表示とリポジトリの URL だけで、ノートを含まない
//
// 脆弱性の連絡先 (RFC 9116) も同じ扱い。報告する人はログインしていない
const CREDIT_PATHS = new Set([ABOUT_PATH, THIRD_PARTY_LICENSES_PATH, SECURITY_TXT_PATH])

// robots.txt はクローラが認証なしで取りに行く (docs/39-デモ公開計画.md §3)。
// 秘密を含まず、むしろ「デモは disallow」を伝えるために**必ず届く**必要がある。
// ゲートすると app/robots.ts の内容ではなくログイン画面 (200) が返り、
// クローラには「robots 指示が無い = 全許可」に見えてしまい disallow が効かない。
//
// SNS のカード画像も同じ理由で開ける (docs/89-OGP計画.md §4)。1200x630 の絵
// 1 枚で、サイト名とアイコンしか描かれていないので秘密を含まない。
// **閉じると症状が分かりにくい**: メタタグは出るのに画像の取得だけ案内 HTML に
// 化けるので、カードは「出るが画像が無い」形になり、原因が見えない。
// 配信 URL には Next が ?<contenthash> を付けるが、ここの判定は pathname だけを
// 見る (auth/proxyDecision.ts が request.nextUrl.pathname を渡す) ので完全一致でよい。
const CRAWLER_PATHS = new Set(['/robots.txt', '/opengraph-image.png'])

// 図を掴んで動かす殻の本体 (docs/99-フェンスGUI編集計画.md §2 の決め 14)。
// 殻の iframe は **sandbox (同じ出所を与えない)** で動かす。ノート本文から
// 組んだ頁なので、上流のエスケープに漏れがあってもアプリの cookie・localStorage・
// 鍵束に手が届かないようにするため。その代わり、中から取りに行く
// このファイルには session cookie が付かない (出所が不透明で cross-site 扱い)。
// 閉じるとログイン案内が返って殻が動かない。中身は上流 (tommie-fence) が
// GitHub Pages でも配っている静的な JS で、秘密もノートも含まない
const FENCE_PATHS = new Set([FENCE_MAP_SCRIPT])

// ログインの入口そのもの。閉じるとログインできない。
//
// パスキーのログイン 2 口もここに入る (docs/29-パスキー計画.md §6)。
// **登録の口は入らない** — 一覧は auth/paths.ts の PUBLIC_AUTH_PATHS が正本で、
// あちらに「登録側を入れてはいけない」理由を書いた
const LOGIN_PATHS = new Set([LOGIN_PATH, LOGIN_REQUIRED_PATH, ...PUBLIC_AUTH_PATHS])

// CSP 違反の報告先 (lib/security/csp.ts)。ブラウザが未ログインの頁からも POST する。
// 中身は読み捨てるだけで、本文の上限と件数の絞りは route 側 (api/csp-report)
const REPORT_PATHS = new Set([CSP_REPORT_PATH])

// manifest() は APP_ENV を読む (色を変えるため) が、パスの一覧は環境で
// 変わらない。毎リクエスト組み直す必要はないので一度だけ作る
let pwaPathsCache: Set<string> | null = null

export function isPublicPath(pathname: string): boolean {
  pwaPathsCache ??= pwaPaths()
  return (
    LOGIN_PATHS.has(pathname) ||
    pwaPathsCache.has(pathname) ||
    DOCS_PATHS.has(pathname) ||
    CREDIT_PATHS.has(pathname) ||
    CRAWLER_PATHS.has(pathname) ||
    FENCE_PATHS.has(pathname) ||
    REPORT_PATHS.has(pathname)
  )
}

// --- 自前で判定する口 (docs/22-ノート公開計画.md §1) ---
//
// 公開かどうかが**パスではなくデータで決まる**もの。トグルを押すたびに
// この一覧が書き換わる作りにはできないので、判定を二段に分ける。
//
//   isPublicPath      … 誰でも見てよい (静的に決まる)
//   isSelfGuardedPath … proxy では決められない。読み取りだけ通し、ページと
//                       route handler が isPublicItem() で確かめる
//
// **ここに載せる = 無条件公開ではない**。載せた口には必ず自前の判定が要る。
// 逆に、一覧に書いてある口だけが素通しされるので、新しいページを足したときに
// 黙って公開されることはない (既定が閉じている、は保たれる)。
//
// 素通しするのは GET/HEAD だけ (auth/proxyDecision.ts)。書き込み (Server Action の POST) は
// 門番で止める。公開ノートは読み取り専用であって、誰でも書ける口にはしない。

// パスの末尾に itemId を取るもの。/item は本文、/print は QR シール
// (公開ビューにも QR ボタンを出すため。docs/22 §5)
const ITEM_ID_PREFIXES = ['/item/', '/print/']

// メモに貼った画像・音声。閉じたままだと公開ノートを開いた人に画像だけ割れ、
// 音声も再生できない (docs/22 §6, 41-QR-search/docs/12-添付ファイル種類拡張メモ.md)
const IMAGE_PREFIX = '/api/images/'

// 計測ログの取得口 (docs/120-計測テスト自動化計画.md §3)。手元のスクリプトが
// セッション Cookie なしで読むので、取得鍵の照合は route が自分でやる
const PERF_EXPORT_PATH = '/api/logs/perf/export'

// 末尾は itemId (旧番号を含む) / 画像名の書式に**完全一致**すること。前方一致で
// 通すと '/item/4518/edit' のような、別のページを指すパスまで素通しする
export function isSelfGuardedPath(pathname: string): boolean {
  if (pathname === PERF_EXPORT_PATH) {
    return true
  }
  // 短縮 URL (docs/111)。番号だけを受け、proxy が公開ノートだけで引き直す。
  // id は載せない口なので UUID は通さない
  if (pathname.startsWith(SHORT_ITEM_PREFIX)) {
    return isLegacyItemNo(pathname.slice(SHORT_ITEM_PREFIX.length))
  }
  const itemIdPrefix = ITEM_ID_PREFIXES.find((prefix) => pathname.startsWith(prefix))
  if (itemIdPrefix !== undefined) {
    // 旧番号 (/item/1003) も通す。印刷済みのシールを未ログインで読んだときに
    // ページ側が公開ノートだけで引き直す (lib/auth/pageGuard.ts。docs/107 §3-2)
    const key = pathname.slice(itemIdPrefix.length)
    return isValidItemId(key) || isLegacyItemNo(key)
  }

  if (pathname.startsWith(IMAGE_PREFIX)) {
    return isValidAttachmentName(pathname.slice(IMAGE_PREFIX.length))
  }

  return false
}

// --- セッションを持たない相手が叩く口 (docs/138-MCP対応計画.md §2) ---
//
// MCP の口・OAuth のトークンと登録の口・メタデータ。叩くのは Claude のサーバで、
// セッション Cookie を持たない。**どのメソッドも**素通しし (POST が本体)、route が
// 自分で確かめる (MCP は Bearer、トークンの口は認可コードと PKCE、登録口は届け先の
// 許可リスト)。MCP_ENABLED が無ければ route が 404 を返す。
//
// 同意の画面 (/oauth/authorize) と「許可」の口はここに入れない。あれはログインした
// 本人のブラウザが開くもので、いつもの門番を通す
const OAUTH_SELF_GUARDED = new Set(OAUTH_SELF_GUARDED_PATHS)

export function isOAuthSelfGuardedPath(pathname: string): boolean {
  return OAUTH_SELF_GUARDED.has(pathname) || isMcpKeyPath(pathname) || isMcpKeyMetadataPath(pathname)
}
