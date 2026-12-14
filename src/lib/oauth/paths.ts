// MCP と OAuth の口の URL (docs/138-MCP対応計画.md §2)。
//
// route handler (実体)、auth/publicPaths.ts (門番を素通しさせる側)、メタデータ
// (クライアントへ教える側)、同意の画面 (fetch する側) の 4 か所が同じ文字列を要る。
// 手で書き写すと片方だけ古いまま残る (auth/paths.ts と同じ理由)。
//
// 何も import しない葉にしておく。proxy の束 (publicPaths.ts) からも読むため

// MCP の口 (Streamable HTTP)。メタデータの resource はこの URL と完全一致させる
export const MCP_PATH = '/api/mcp'

// 同意の画面。利用者のブラウザで開く (ログインのセッションで守る)
export const OAUTH_AUTHORIZE_PATH = '/oauth/authorize'
// 同意の画面が「許可 / 拒否」を送る口 (ログイン必須・同じ出所から)
export const OAUTH_DECISION_PATH = '/api/oauth/authorize'
// 接続の受付を開く / 閉じる口と、接続を全部切る口 (ログイン必須・同じ出所から)
export const OAUTH_WINDOW_PATH = '/api/oauth/window'
export const OAUTH_CONNECTIONS_PATH = '/api/oauth/connections'
// 受付を開く設定の画面
export const MCP_SETTINGS_PATH = '/settings/mcp'
// クライアント (Claude のサーバ) が直接叩く口
export const OAUTH_TOKEN_PATH = '/api/oauth/token'
export const OAUTH_REGISTER_PATH = '/api/oauth/register'

// メタデータ (RFC 8414 / RFC 9728)。保護リソースの方は MCP のパスを後ろに付けた
// 形 (/.well-known/oauth-protected-resource/api/mcp) でも引かれる
export const AUTHORIZATION_SERVER_METADATA_PATH = '/.well-known/oauth-authorization-server'
export const PROTECTED_RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource'
export const PROTECTED_RESOURCE_METADATA_MCP_PATH = `${PROTECTED_RESOURCE_METADATA_PATH}${MCP_PATH}`

// セッションを持たない相手 (Claude のサーバ) が叩く口。門番 (proxy) はどのメソッドも
// 素通しし、route が自分で確かめる (MCP は Bearer、トークンの口は認可コードと PKCE、
// 登録口はリダイレクト先の許可リスト、メタデータは公開して困らない)
export const OAUTH_SELF_GUARDED_PATHS: readonly string[] = [
  MCP_PATH,
  OAUTH_TOKEN_PATH,
  OAUTH_REGISTER_PATH,
  AUTHORIZATION_SERVER_METADATA_PATH,
  PROTECTED_RESOURCE_METADATA_PATH,
  PROTECTED_RESOURCE_METADATA_MCP_PATH,
]
