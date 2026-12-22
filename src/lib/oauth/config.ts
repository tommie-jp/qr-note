// MCP と OAuth を開けるかと、外へ名乗る URL (docs/138-MCP対応計画.md §2)
import { isDemoMode, mcpEnabledEnv, oauthExtraRedirectUrisEnv } from '../appEnv'
import { siteBaseUrl } from '../site'
import { mcpKeyPath } from './paths'

// MCP_ENABLED=1 のときだけ開く。デモでは開けない — デモは共有の書き込み可サイトで、
// 外の AI に長く効くトークンを配る理由がない (docs/38)
export function isMcpEnabled(): boolean {
  return mcpEnabledEnv() === '1' && !isDemoMode()
}

// issuer と resource の起点。QR シール・OGP と同じ「このサイトはどの URL で見えて
// いるか」の問いなので、QR_BASE_URL (site.ts) を使う
export function oauthIssuer(): string {
  return siteBaseUrl().origin
}

// 保護リソース (MCP の口) の URL。メタデータの resource はこれと完全一致させる
export function mcpResourceUrl(urlKey: string): string {
  return `${oauthIssuer()}${mcpKeyPath(urlKey)}`
}

export function extraRedirectUris(): string[] {
  return (oauthExtraRedirectUrisEnv() ?? '').split(/\s+/).filter((uri) => uri !== '')
}
