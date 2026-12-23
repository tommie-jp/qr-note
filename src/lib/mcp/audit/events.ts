// MCP の出来事の種類と、画面に出す言葉 (docs/142-MCPの記録と遮断.md §2)。
// DB も Request も知らない

export const MCP_EVENT_LABELS = {
  connect: '接続',
  call: '呼び出し',
  register: '接続の申し込み',
  window_open: '受付を開いた',
  window_close: '受付を閉じた',
  consent_allow: '接続を許可した',
  consent_deny: '接続を拒否した',
  token_issue: 'トークンを発行',
  token_refresh: 'トークンを更新',
  token_fail: 'トークンの発行に失敗',
  token_reuse: '使用済みトークンの再利用 (盗用の疑い)',
  auth_fail: '無効なトークン',
  bad_key: '違う URL に来た',
  stopped_call: '停止中に来た',
  revoke: '接続を切った',
  revoke_all: 'すべての接続を切った',
  stop: '緊急停止',
  resume: '停止を解いた',
  readonly_on: '読み取り専用にした',
  readonly_off: '書き込みを許した',
  write_limit: '書き込みの上限で読み取り専用にした',
} as const

export type McpEventKind = keyof typeof MCP_EVENT_LABELS

// 1 時間にこれより多く書こうとしたら、読み取り専用に切り替える
export const WRITE_LIMIT_PER_HOUR = 30

// 失敗が 1 時間にこれだけ重なったら、急増と見る
const BURST_COUNT = 20
const ALWAYS_ALERT: readonly McpEventKind[] = ['consent_allow', 'token_reuse', 'write_limit']
const BURST_ALERT: readonly McpEventKind[] = ['auth_fail', 'bad_key']

export const ALERT_QUERY = { always: ALWAYS_ALERT, burst: BURST_ALERT, burstCount: BURST_COUNT }

// メニューに印を出す出来事か
export function isAlertEvent(kind: McpEventKind, count: number): boolean {
  return ALWAYS_ALERT.includes(kind) || (BURST_ALERT.includes(kind) && count >= BURST_COUNT)
}

// 件数の掃除で消さない種類 (接続と遮断の跡)。期間でだけ消す
export const KEPT_KINDS: readonly McpEventKind[] = [
  'register',
  'window_open',
  'consent_allow',
  'consent_deny',
  'token_reuse',
  'revoke',
  'revoke_all',
  'stop',
  'resume',
  'readonly_on',
  'readonly_off',
  'write_limit',
]

// 「失敗・不審」の絞り込みで、成否に依らず出す種類
export const PROBLEM_KINDS: readonly McpEventKind[] = [
  'auth_fail',
  'bad_key',
  'stopped_call',
  'token_fail',
  'token_reuse',
  'write_limit',
]

export const MCP_LOG_FILTERS = { all: 'すべて', writes: '書き込み', problems: '失敗・不審' } as const
export type McpLogFilter = keyof typeof MCP_LOG_FILTERS

export function logFilterOf(value: unknown): McpLogFilter {
  return value === 'writes' || value === 'problems' ? value : 'all'
}

export function labelOfKind(kind: string): string {
  return (MCP_EVENT_LABELS as Record<string, string>)[kind] ?? kind
}
