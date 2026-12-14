// 認可コードの控え (docs/138-MCP対応計画.md §3-3)。
//
// **DB ではなくプロセスの記憶に置く。** コードは数分で使い捨てるもので、再起動で
// 消えても Claude が接続をやり直すだけで済む。パスキーのチャレンジ
// (auth/webauthnChallenge.ts) と同じ判断。本番は Node のプロセス 1 つなので
// 発行と交換が別のプロセスに割れることはない。
//
// 控えにはコードのハッシュだけを持つ (生のコードは届け先の URL にしか無い)
import { createSessionToken, hashSessionToken } from '../auth/sessionToken'

export interface CodeGrant {
  clientId: string
  redirectUri: string
  codeChallenge: string
  userName: string
  scope: string
}

interface Entry extends CodeGrant {
  expiresAt: number
}

// 5 分。人が「許可」を押してから Claude が交換に来るまでは数秒
export const CODE_TTL_MS = 5 * 60 * 1000
// 乱打で記憶を食われないための上限。超えたら古い順に捨てる (Map は挿入順)
const MAX_CODES = 100

const codes = new Map<string, Entry>()

function sweep(now: number): void {
  for (const [key, entry] of codes) {
    if (entry.expiresAt <= now) {
      codes.delete(key)
    }
  }
  while (codes.size >= MAX_CODES) {
    const oldest = codes.keys().next()
    if (oldest.done) {
      break
    }
    codes.delete(oldest.value)
  }
}

export function issueCode(grant: CodeGrant, now: number = Date.now()): string {
  sweep(now)
  const code = createSessionToken()
  codes.set(hashSessionToken(code), { ...grant, expiresAt: now + CODE_TTL_MS })
  return code
}

// コードを引き換える。**当たっても外れても 1 回で消す** (二度使えない)
export function consumeCode(code: string, now: number = Date.now()): CodeGrant | null {
  const key = hashSessionToken(code)
  const entry = codes.get(key)
  codes.delete(key)
  if (entry === undefined || entry.expiresAt <= now) {
    return null
  }
  const { expiresAt: _expiresAt, ...grant } = entry
  return grant
}

// その利用者の、まだ引き換えられていないコードを全部捨てる。捨てた数を返す。
// 「すべての接続を切る」(api/oauth/connections) が呼ぶ — トークンだけ消しても、
// 許可した直後のコードが残っていれば 5 分の間はそこから新しいトークンが出る
export function dropCodesOf(userName: string): number {
  let dropped = 0
  for (const [key, entry] of codes) {
    if (entry.userName === userName) {
      codes.delete(key)
      dropped += 1
    }
  }
  return dropped
}

// テスト用
export function clearCodesForTest(): void {
  codes.clear()
}
