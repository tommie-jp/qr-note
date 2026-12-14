// 動的クライアント登録の口 (docs/138-MCP対応計画.md §3-1)。Claude のサーバが直接叩く。
// 門番 (proxy) は素通しし (lib/oauth/paths.ts)、届け先の許可リストで絞る
import type { NextResponse } from 'next/server'
import { runCommand } from '@/lib/api/runCommand'
import { extraRedirectUris, isMcpEnabled } from '@/lib/oauth/config'
import { handleRegistration } from '@/lib/oauth/registration'
import { oauthDisabled } from '@/lib/oauth/responses'
import { registerClient } from '@/lib/oauth/store'
import { readJsonObject } from '@/lib/route/parse'

export async function POST(request: Request): Promise<NextResponse> {
  if (!isMcpEnabled()) {
    return oauthDisabled()
  }
  const body = await readJsonObject(request)
  return runCommand('OAuth のクライアント登録', () =>
    handleRegistration(body, {
      registerClient,
      extraRedirectUris: extraRedirectUris(),
      now: () => new Date(),
    }),
  )
}
