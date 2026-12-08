import { cookies } from 'next/headers'
import type { NextResponse } from 'next/server'
import { preferenceCookie } from '@/lib/prefs/preferenceCookie'
import {
  parseLayoutFieldsStrict,
  ROW_FIELDS_COOKIE,
  serializeLayoutFields,
} from '@/lib/prefs/listDisplay'
import { VIEW_MODE_COOKIE, VIEW_MODE_COOKIE_MAX_AGE, VIEW_MODES, type ViewMode } from '@/lib/prefs/viewMode'
import { guardRequest } from '@/lib/route/guard'
import { parseJsonBody } from '@/lib/route/parse'
import { apiOk } from '@/lib/route/respond'

// 検索結果の表示 (レイアウトと行に出す項目) を cookie に書く口 (docs/118 §10 案 B・
// docs/134)。本文は { mode: 'list' | 'grid' | 'image', fields: 'list:img|grid:…' }。
// 2 つは**組で書く** — 片方だけ書くと、旧い view (中) からの読み替えのような
// 「cookie の組み合わせで決まる値」が途中の形で残る。
//
// **サーバアクションにしない** (ペイン構成の口 api/settings/pane-mode と同じ判断)。
// アクションは描き直した一覧を応答に載せて返すので、押してから見た目が変わる
// までに回線の往復を必ず 1 回待つ (本番で 150〜270ms)。釦は押した瞬間に一覧を
// 新しいモードで描き替え (pendingViewMode)、ここで cookie だけ書いてから
// router.refresh() で足りない材料 (カードの本文プレビュー・数式) を埋める。
// JS が動かないときの受け皿として、Server Action (setViewModeAction) は残す。
//
// **デモでも許す。** 値は端末の cookie に載るだけ (ペイン構成と同じ)
export async function PUT(request: Request): Promise<NextResponse> {
  const guard = await guardRequest(request, { demo: 'allow' })
  if (!guard.ok) {
    return guard.response
  }

  // **知らない値は畳まず断る。** 既定 (リスト) へ寄せると、送り手は押した
  // 表示になったと思い込んだまま画面と cookie が食い違う。旧い値 (compact など)
  // も断る — 読み替えるのは cookie に残った物だけで、新しく書かせはしない
  const parsed = await parseJsonBody(request, (body) => {
    const { mode, fields } = body
    const layoutFields = parseLayoutFieldsStrict(fields)
    return VIEW_MODES.includes(mode as ViewMode) && layoutFields !== null
      ? { mode: mode as ViewMode, fields: serializeLayoutFields(layoutFields) }
      : null
  })
  if (!parsed.ok) {
    return parsed.response
  }

  const store = await cookies()
  const options = preferenceCookie(VIEW_MODE_COOKIE_MAX_AGE)
  store.set(VIEW_MODE_COOKIE, parsed.value.mode, options)
  store.set(ROW_FIELDS_COOKIE, parsed.value.fields, options)
  return apiOk(parsed.value)
}
