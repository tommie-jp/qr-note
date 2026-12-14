// 同意の画面 (app/oauth/authorize) の「許可 / 拒否」を受ける口
// (docs/138-MCP対応計画.md §3-2)。
//
// ログイン必須・同じ出所から (guardRequest)。デモでは閉じる。画面で通した要求を
// そのまま信じず、ここでもう一度 checkAuthorizeRequest を通す。
//
// 応答は届け先の URL を封筒で返し、画面が location.assign で移る。HTML の form の
// POST から 303 で外へ送ると、頁の CSP の form-action (自分の出所だけ) が
// 送り先の claude.ai を止める (Chrome はリダイレクト先まで form-action を当てる)
import type { NextResponse } from 'next/server'
import { runCommand } from '@/lib/api/runCommand'
import { checkAuthorizeRequest, redirectWith } from '@/lib/oauth/authorizeRequest'
import { issueCode } from '@/lib/oauth/codeStore'
import { extraRedirectUris, isMcpEnabled, mcpResourceUrl, oauthIssuer } from '@/lib/oauth/config'
import { oauthDisabled } from '@/lib/oauth/responses'
import { findClient } from '@/lib/oauth/store'
import { guardRequest } from '@/lib/route/guard'
import { readJsonObject } from '@/lib/route/parse'
import { apiFail, apiOk } from '@/lib/route/respond'

export async function POST(request: Request): Promise<NextResponse> {
  if (!isMcpEnabled()) {
    return oauthDisabled()
  }
  const guard = await guardRequest(request, { demo: 'deny' })
  if (!guard.ok) {
    return guard.response
  }
  const body = await readJsonObject(request)
  if (body === null) {
    return apiFail('リクエストの形式が正しくありません', 400)
  }
  const get = (name: string): string | null => {
    const value = body[name]
    return typeof value === 'string' ? value : null
  }
  return runCommand('OAuth の同意', async () => {
    const check = await checkAuthorizeRequest(get, {
      findClient,
      resourceUrl: mcpResourceUrl(),
      extraRedirectUris: extraRedirectUris(),
    })
    if (!check.ok) {
      return apiFail(check.message, 400)
    }
    const { request: req } = check
    if (get('decision') !== 'allow') {
      return apiOk({ redirect: redirectWith(req, oauthIssuer(), { error: 'access_denied' }) })
    }
    const code = issueCode({
      clientId: req.clientId,
      redirectUri: req.redirectUri,
      codeChallenge: req.codeChallenge,
      userName: guard.user,
      scope: req.scope,
    })
    return apiOk({ redirect: redirectWith(req, oauthIssuer(), { code }) })
  })
}
