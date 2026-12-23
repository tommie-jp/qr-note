// MCP と OAuth の口の URL (docs/138-MCP対応計画.md §2)。
//
// route handler (実体)、auth/publicPaths.ts (門番を素通しさせる側)、メタデータ
// (クライアントへ教える側)、同意の画面 (fetch する側) の 4 か所が同じ文字列を要る。
// 手で書き写すと片方だけ古いまま残る (auth/paths.ts と同じ理由)。
//
// 何も import しない葉にしておく。proxy の束 (publicPaths.ts) からも読むため

// MCP の口 (Streamable HTTP) は、この後ろに利用者ごとの秘密の鍵を付けた形
// (/api/mcp/<64 桁の 16 進>) でだけ開く。鍵の無い /api/mcp には口を置かない。
// Claude の送信元 IP は全員で共有なので、URL を知らない相手には口の在りかも見せない。
// 鍵は oauth/urlKey.ts。nginx の map と location も同じ形を通す
export const MCP_PATH = '/api/mcp'
const MCP_KEY_SOURCE = '[0-9a-f]{64}'
export const MCP_KEY_PATTERN = new RegExp(`^${MCP_KEY_SOURCE}$`)
export const mcpKeyPath = (key: string): string => `${MCP_PATH}/${key}`

// 同意の画面。利用者のブラウザで開く (ログインのセッションで守る)
export const OAUTH_AUTHORIZE_PATH = '/oauth/authorize'
// 同意の画面が「許可 / 拒否」を送る口 (ログイン必須・同じ出所から)
export const OAUTH_DECISION_PATH = '/api/oauth/authorize'
// 接続の受付を開く / 閉じる口と、接続を全部切る口 (ログイン必須・同じ出所から)
export const OAUTH_WINDOW_PATH = '/api/oauth/window'
export const OAUTH_CONNECTIONS_PATH = '/api/oauth/connections'
// 緊急停止・読み取り専用の切り替え (ログイン必須・同じ出所から。docs/142)
export const OAUTH_CONTROL_PATH = '/api/oauth/control'
// 受付を開く設定の画面と、記録の画面
export const MCP_SETTINGS_PATH = '/settings/mcp'
export const MCP_LOG_PATH = `${MCP_SETTINGS_PATH}/log`
// クライアント (Claude のサーバ) が直接叩く口
export const OAUTH_TOKEN_PATH = '/api/oauth/token'
export const OAUTH_REGISTER_PATH = '/api/oauth/register'

// メタデータ (RFC 8414 / RFC 9728)。保護リソースの方は MCP のパス (鍵まで) を後ろに
// 付けた形にだけ置く — 鍵の無い場所に置くと、そこから鍵が漏れる
export const AUTHORIZATION_SERVER_METADATA_PATH = '/.well-known/oauth-authorization-server'
export const PROTECTED_RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource'
export const PROTECTED_RESOURCE_METADATA_MCP_PATH = `${PROTECTED_RESOURCE_METADATA_PATH}${MCP_PATH}`

const MCP_KEY_PATH = new RegExp(`^${MCP_PATH}/${MCP_KEY_SOURCE}$`)
const MCP_KEY_METADATA_PATH = new RegExp(
  `^${PROTECTED_RESOURCE_METADATA_MCP_PATH.replaceAll('.', '\\.')}/${MCP_KEY_SOURCE}$`,
)
export const isMcpKeyPath = (pathname: string): boolean => MCP_KEY_PATH.test(pathname)
export const isMcpKeyMetadataPath = (pathname: string): boolean => MCP_KEY_METADATA_PATH.test(pathname)

// セッションを持たない相手 (Claude のサーバ) が叩く口。門番 (proxy) はどのメソッドも
// 素通しし、route が自分で確かめる (MCP は鍵と Bearer、トークンの口は認可コードと PKCE、
// 登録口はリダイレクト先の許可リスト、メタデータは鍵を知る相手にだけ返す)。
// このほかに、鍵の付いた 2 つの口 (上の isMcpKey…) も素通しする
export const OAUTH_SELF_GUARDED_PATHS: readonly string[] = [
  OAUTH_TOKEN_PATH,
  OAUTH_REGISTER_PATH,
  AUTHORIZATION_SERVER_METADATA_PATH,
]
