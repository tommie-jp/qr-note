// いいねの付け外し (docs/136-いいね計画.md)。デモでも開けておく — 編集や
// ゴミ箱と同じく試せる操作で、公開 (外へ出る)・オフライン (全文を持ち出す)
// のような封じる理由が無い
import type { NextResponse } from 'next/server'
import { toItemDto } from '@/lib/api/itemDto'
import { guardItemRoute, type ItemRouteContext } from '@/lib/api/itemRoute'
import { runCommand } from '@/lib/api/runCommand'
import { setNoteLiked } from '@/lib/commands/noteCommands'
import { parseJsonBody } from '@/lib/route/parse'
import { apiOk } from '@/lib/route/respond'

export async function PUT(request: Request, context: ItemRouteContext): Promise<NextResponse> {
  const guard = await guardItemRoute(request, context)
  if (!guard.ok) {
    return guard.response
  }
  // 送るのは望む状態 (「裏返せ」ではない)。二重送信で逆に倒れない
  const body = await parseJsonBody(request, ({ liked }) =>
    typeof liked === 'boolean' ? { liked } : null,
  )
  if (!body.ok) {
    return body.response
  }
  const { itemId } = guard
  return runCommand('いいねの切り替え', async () => {
    const item = await setNoteLiked(itemId, body.value.liked)
    return apiOk({ item: toItemDto(item) })
  })
}
