// OAuth のリダイレクト先として認める URL (docs/138-MCP対応計画.md §3-2)。DB にも
// Request にも触らない純関数。
//
// 登録口 (DCR) は誰でも叩ける。それでも**認可コードの届け先を Claude に限る**ので、
// 知らない誰かがクライアントを登録しても、同意の画面で「許可」を押したコードは
// Claude にしか渡らない。届け先は 2 種類だけ:
//
//   - Claude (claude.ai・デスクトップ・スマホ) のコールバック。完全一致
//   - Claude Code などのループバック (http://localhost:<任意>/callback)。
//     ポートは毎回変わるので無視して比べる (RFC 8252 §7.3)
//
// 増やしたいときは env OAUTH_EXTRA_REDIRECT_URIS (完全一致) で足す

export const CLAUDE_REDIRECT_URI = 'https://claude.ai/api/mcp/auth_callback'

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const LOOPBACK_PATH = '/callback'

function parse(raw: string): URL | null {
  try {
    return new URL(raw)
  } catch {
    return null
  }
}

// ループバックのコールバックか。資格情報・フラグメントを持つものは断る
function isLoopback(url: URL): boolean {
  return (
    url.protocol === 'http:' &&
    LOOPBACK_HOSTS.has(url.hostname) &&
    url.pathname === LOOPBACK_PATH &&
    url.username === '' &&
    url.password === '' &&
    url.hash === ''
  )
}

// 登録してよい届け先か
export function isAllowedRedirectUri(raw: string, extra: readonly string[] = []): boolean {
  if (raw === CLAUDE_REDIRECT_URI || extra.includes(raw)) {
    return true
  }
  const url = parse(raw)
  return url !== null && isLoopback(url)
}

// 認可の要求が名乗った届け先が、登録した届け先のどれかと一致するか。
// ループバックだけはポートを無視する (ホストとパスとクエリは一致させる)
export function matchesRegisteredRedirectUri(registered: readonly string[], requested: string): boolean {
  if (registered.includes(requested)) {
    return true
  }
  const url = parse(requested)
  if (url === null || !isLoopback(url)) {
    return false
  }
  return registered.some((candidate) => {
    const reg = parse(candidate)
    return (
      reg !== null &&
      isLoopback(reg) &&
      reg.hostname === url.hostname &&
      reg.pathname === url.pathname &&
      reg.search === url.search
    )
  })
}
