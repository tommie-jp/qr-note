// 同意の画面 (app/oauth/authorize) の「許可 / 拒否」を受ける口
// (docs/138-MCP対応計画.md §3-2)。
//
// ログイン必須・同じ出所から (guardRequest)。デモでは閉じる。画面で通した要求を
// そのまま信じず、ここでもう一度 checkAuthorizeRequest を通す。
//
// **接続の受付 (connectWindow.ts) が開いている間だけ通す。** 受付は利用者が設定の
// 画面で開く 10 分で、開く口は「ログインし直して 10 分以内」。他人が始めた接続の
// URL を踏まされても、盗んだセッションで開かれても、受付が閉じていれば鍵は出ない。
// 通すのは、いまの受付を開いた後に届いた登録だけ (前の受付の間に仕込まれた登録を
// 通さない)。「許可する」を 1 回通したら受付を閉じる (同じ受付で 2 つ目の接続を通さない)
//
// 応答は届け先の URL を封筒で返し、画面が location.assign で移る。HTML の form の
// POST から 303 で外へ送ると、頁の CSP の form-action (自分の出所だけ) が
// 送り先の claude.ai を止める (Chrome はリダイレクト先まで form-action を当てる)
import type { NextResponse } from 'next/server'
import { runCommand } from '@/lib/api/runCommand'
import { logMcpEvent } from '@/lib/mcp/audit/eventStore'
import { requestIp } from '@/lib/mcp/audit/source'
import { checkAuthorizeRequest, redirectWith, type AuthorizeRequest } from '@/lib/oauth/authorizeRequest'
import { issueCode } from '@/lib/oauth/codeStore'
import {
  CONNECT_WINDOW_CLOSED_MESSAGE,
  CONNECT_WINDOW_STALE_CLIENT_MESSAGE,
  isRegisteredInWindow,
} from '@/lib/oauth/connectWindow'
import { claimConnectWindow, connectWindowUntil } from '@/lib/oauth/connectWindowStore'
import { extraRedirectUris, isMcpEnabled, oauthIssuer } from '@/lib/oauth/config'
import { oauthDisabled } from '@/lib/oauth/responses'
import { findClient } from '@/lib/oauth/store'
import { guardRequest } from '@/lib/route/guard'
import { readJsonObject } from '@/lib/route/parse'
import { apiFail, apiOk } from '@/lib/route/respond'
import { mcpResourceUrlOf } from '@/lib/oauth/urlKeyStore'

interface Decision {
  readonly user: string
  // 受付を閉じる時刻
  readonly until: Date
  readonly allowed: boolean
  readonly ip: string
}

// 通った要求に、許可 / 拒否の返事を作る
async function decide(req: AuthorizeRequest, { user, until, allowed, ip }: Decision): Promise<NextResponse> {
  if (!isRegisteredInWindow(req.registeredAt, until)) {
    return apiFail(CONNECT_WINDOW_STALE_CLIENT_MESSAGE, 403)
  }
  const consent = { userName: user, ip, clientName: req.clientName }
  if (!allowed) {
    await logMcpEvent({ kind: 'consent_deny', ...consent })
    return apiOk({ redirect: redirectWith(req, oauthIssuer(), { error: 'access_denied' }) })
  }
  // 先に受付を使い切る。使えなかったらコードを出さない (もう 1 つの「許可する」が
  // 先に通った・出してから閉じるのに失敗して受付が開いたまま残る、のどちらも防ぐ)
  if ((await claimConnectWindow(user)) === null) {
    return apiFail(CONNECT_WINDOW_CLOSED_MESSAGE, 403)
  }
  const code = issueCode({
    clientId: req.clientId,
    redirectUri: req.redirectUri,
    codeChallenge: req.codeChallenge,
    userName: user,
    scope: req.scope,
  })
  await logMcpEvent({ kind: 'consent_allow', ...consent })
  console.info(`MCP の接続を許可しました (user=${user}, client=${req.clientName})`)
  return apiOk({ redirect: redirectWith(req, oauthIssuer(), { code }) })
}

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
    const until = await connectWindowUntil(guard.user)
    if (until === null) {
      return apiFail(CONNECT_WINDOW_CLOSED_MESSAGE, 403)
    }
    const check = await checkAuthorizeRequest(get, {
      findClient,
      resourceUrl: await mcpResourceUrlOf(guard.user),
      extraRedirectUris: extraRedirectUris(),
    })
    if (!check.ok) {
      return apiFail(check.message, 400)
    }
    return decide(check.request, {
      user: guard.user,
      until,
      allowed: get('decision') === 'allow',
      ip: requestIp(request.headers),
    })
  })
}
