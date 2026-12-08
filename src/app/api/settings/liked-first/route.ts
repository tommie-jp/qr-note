// 「いいねを上に」の cookie (docs/136-いいね計画.md §2)
import { cookies } from 'next/headers'
import type { NextResponse } from 'next/server'
import {
  LIKED_FIRST_COOKIE,
  LIKED_FIRST_COOKIE_MAX_AGE,
  serializeLikedFirst,
} from '@/lib/prefs/likedFirst'
import { preferenceCookie } from '@/lib/prefs/preferenceCookie'
import { guardRequest } from '@/lib/route/guard'
import { parseJsonBody } from '@/lib/route/parse'
import { apiOk } from '@/lib/route/respond'

export async function PUT(request: Request): Promise<NextResponse> {
  const guard = await guardRequest(request, { demo: 'allow' })
  if (!guard.ok) {
    return guard.response
  }
  const body = await parseJsonBody(request, ({ likedFirst }) =>
    typeof likedFirst === 'boolean' ? { likedFirst } : null,
  )
  if (!body.ok) {
    return body.response
  }
  const store = await cookies()
  // **httpOnly にしない** (他の好みの cookie との違い)。端末が読む場所が 2 つ
  // ある — 並び順のメニューのチェックと、圏外の一覧の並び (offline/location.ts)。
  // 中身は入/切の 1 文字で、読まれて困る値ではない。
  // 端末で document.cookie に直接書かないのは、Safari が JS の書いた cookie を
  // 7 日で消すため (サーバが Set-Cookie で書いた物は寿命どおり残る)
  store.set(LIKED_FIRST_COOKIE, serializeLikedFirst(body.value.likedFirst), {
    ...preferenceCookie(LIKED_FIRST_COOKIE_MAX_AGE),
    httpOnly: false,
  })
  return apiOk({ likedFirst: body.value.likedFirst })
}
