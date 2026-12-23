// MCP に来た要求の送信元 (docs/142 §3)。
//
// claude.ai と Claude のアプリは Anthropic のサーバから来るので、IP では利用者を
// 見分けられない (全員で共有)。画面に出すのは「どの経路か」だけ
import { BlockList, isIP } from 'node:net'
import { classifyClientAddress, REAL_IP_HEADER, type ConnectionRoute } from '../../diag/connectionRoute'

// Anthropic が公表している送信元。nginx の geo $qr_claude と揃える
const CLAUDE = new BlockList()
CLAUDE.addSubnet('160.79.104.0', 21, 'ipv4')
CLAUDE.addSubnet('153.61.208.0', 20, 'ipv4')

const ROUTE_LABEL: Readonly<Record<ConnectionRoute, string>> = {
  tailscale: 'Tailscale (自分の端末)',
  host: 'サーバ自身',
  lan: 'LAN',
  public: 'インターネット',
  unknown: '不明',
}

// nginx が $remote_addr で上書きするヘッダ。X-Forwarded-For は見ない
// (diag/connectionRoute.ts の注)
export function requestIp(headers: Headers): string {
  const value = (headers.get(REAL_IP_HEADER) ?? '').trim()
  return isIP(value) === 0 ? '' : value
}

export function sourceLabel(ip: string): string {
  const plain = ip.toLowerCase().startsWith('::ffff:') ? ip.slice(7) : ip
  if (isIP(plain) === 4 && CLAUDE.check(plain, 'ipv4')) {
    return 'Claude のサーバ (Anthropic)'
  }
  return ROUTE_LABEL[classifyClientAddress(plain)]
}
