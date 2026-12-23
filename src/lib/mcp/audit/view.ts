// 記録を画面に出す形にする (docs/142 §5)。日時や経路はここで文字列にする
// (サーバとブラウザで書式がずれないように)
import 'server-only'
import type { McpEventView } from '@/components/oauth/McpEventList'
import { isAdminUser } from '../../auth/admin'
import { formatJstDateTime } from '../../datetime'
import { prisma } from '../../db'
import { permissionsOf } from '../../oauth/permissions'
import { listGrants } from '../../oauth/store'
import { isValidItemId } from '../../validation'
import { readMcpSeenAt } from '../control/state'
import { hasAlertSince, lastUseByGrant, listMcpEvents } from './eventStore'
import { labelOfKind, type McpLogFilter } from './events'
import { sourceLabel } from './source'

// 見せる行の持ち主。相手が誰か分からない出来事 ('') は管理者にだけ
const visibleNames = (user: string): string[] => (isAdminUser(user) ? [user, ''] : [user])

async function noteTitles(itemIds: readonly string[]): Promise<Map<string, string>> {
  const ids = [...new Set(itemIds.filter(isValidItemId))]
  const rows = await prisma.item.findMany({
    where: { itemId: { in: ids }, deletedAt: null },
    select: { itemId: true, title: true },
  })
  return new Map(rows.map((row) => [row.itemId, row.title || '(題なし)']))
}

export async function loadMcpEvents(
  user: string,
  options: { filter: McpLogFilter; page: number; pageSize?: number },
): Promise<{ events: McpEventView[]; hasMore: boolean }> {
  const { events, hasMore } = await listMcpEvents({ userNames: visibleNames(user), ...options })
  const titles = await noteTitles(events.flatMap((event) => (event.itemId === null ? [] : [event.itemId])))
  return {
    hasMore,
    events: events.map((event) => {
      const title = event.itemId === null ? undefined : titles.get(event.itemId)
      return {
        id: event.id,
        time: formatJstDateTime(event.lastAt),
        label: labelOfKind(event.kind),
        tool: event.tool,
        failed: event.ok === false,
        pending: event.ok === null,
        clientName: event.clientName,
        source: sourceLabel(event.ip),
        ip: event.ip,
        // ゴミ箱・削除済みのノートはリンクにしない
        note: event.itemId !== null && title !== undefined ? { itemId: event.itemId, title } : null,
        detail: event.detail,
        count: event.count,
      }
    }),
  }
}

export async function loadConnections(user: string) {
  const grants = await listGrants(user)
  // 記録が読めなくても、接続は一覧に出して切れるようにする
  const lastUse = await lastUseByGrant(
    user,
    grants.map((grant) => grant.grantId),
  ).catch((error: unknown) => {
    console.error('MCP の最後の利用を読めませんでした', error)
    return new Map<string, { at: Date; ip: string }>()
  })
  return grants.map((grant) => {
    const last = lastUse.get(grant.grantId)
    return {
      grantId: grant.grantId,
      clientName: grant.clientName,
      target: permissionsOf(grant.scope).target,
      connectedAt: formatJstDateTime(grant.connectedAt),
      lastUsed: last === undefined ? null : `${formatJstDateTime(last.at)} · ${sourceLabel(last.ip)}`,
    }
  })
}

// 記録の一覧が読めなくても、画面 (緊急停止の釦) は出す。読めなければ null
export async function tryLoadMcpEvents(user: string, options: Parameters<typeof loadMcpEvents>[1]) {
  try {
    return await loadMcpEvents(user, options)
  } catch (error) {
    console.error('MCP の記録を読めませんでした', error)
    return null
  }
}

// メニューに印を出すか。画面の外枠から呼ぶので、失敗しても画面は出す
export async function hasMcpAlert(user: string): Promise<boolean> {
  try {
    return await hasAlertSince(visibleNames(user), await readMcpSeenAt(user))
  } catch (error) {
    console.error('MCP の記録の印を調べられませんでした', error)
    return false
  }
}
