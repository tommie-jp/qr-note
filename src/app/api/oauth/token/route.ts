// トークンの口 (docs/138-MCP対応計画.md §3-4)。Claude のサーバが直接叩く。
// 門番 (proxy) は素通しし (lib/oauth/paths.ts)、ここが認可コードと PKCE で確かめる
import type { NextResponse } from 'next/server'
import { logTokenFailure, tokenRecorders } from '@/lib/mcp/audit/tokenRecord'
import { requestIp } from '@/lib/mcp/audit/source'
import { consumeCode } from '@/lib/oauth/codeStore'
import { isMcpEnabled } from '@/lib/oauth/config'
import { oauthDisabled, oauthError } from '@/lib/oauth/responses'
import { findClient } from '@/lib/oauth/store'
import { handleTokenRequest } from '@/lib/oauth/tokenEndpoint'
import { runCommand } from '@/lib/api/runCommand'
import { readBodyBounded } from '@/lib/route/boundedBody'
import { mcpResourceUrlOf } from '@/lib/oauth/urlKeyStore'

// 交換の本文は数百バイト。大きな本文を読み込まされないよう早めに打ち切る
const MAX_TOKEN_BODY_BYTES = 16 * 1024

async function readForm(request: Request): Promise<URLSearchParams | null> {
  const bytes = await readBodyBounded(request, MAX_TOKEN_BODY_BYTES)
  if (bytes === null) {
    return null
  }
  const text = new TextDecoder().decode(bytes)
  const type = request.headers.get('content-type') ?? ''
  if (type.includes('application/json')) {
    // 作法は form だが、JSON で来ても読む (断る理由が無い)
    try {
      const body: unknown = JSON.parse(text)
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        return null
      }
      return new URLSearchParams(
        Object.entries(body).filter((e): e is [string, string] => typeof e[1] === 'string'),
      )
    } catch {
      return null
    }
  }
  return new URLSearchParams(text)
}

export async function POST(request: Request): Promise<NextResponse> {
  if (!isMcpEnabled()) {
    return oauthDisabled()
  }
  const form = await readForm(request)
  if (form === null) {
    return oauthError('invalid_request', '本文を読めませんでした')
  }
  const ip = requestIp(request.headers)
  const response = await runCommand('OAuth のトークン発行', () =>
    handleTokenRequest(form, request.headers.get('authorization'), {
      consumeCode: (code) => consumeCode(code),
      findClient,
      ...tokenRecorders(ip),
      resourceUrlOf: mcpResourceUrlOf,
    }),
  )
  if (response.status >= 400) {
    await logTokenFailure(ip)
  }
  return response
}
