// MCP の予定ツールが DB に触る口 (docs/138 §4-3)。tools.ts はこれ越しにしか
// 触らない。保存・ゴミ箱は画面と同じ命令 (lib/commands) を通す — 版の照合
// (docs/87)・git 履歴・公開ページの描き直しが画面から書いたときと揃う
import 'server-only'
import { applyTrashOp } from '@/lib/commands/bulkCommands'
import { saveNote } from '@/lib/commands/noteCommands'
import { newItemId } from '@/lib/items/itemId'
import { getItem } from '@/lib/items/read'
import { loadEventsBetween } from '../api/calendarQuery'
import type { CalendarRepo } from './tools'

export const calendarRepo: CalendarRepo = {
  listEvents: loadEventsBetween,
  async getNote(itemId) {
    const item = await getItem(itemId)
    if (item === null) {
      return null
    }
    return {
      itemId: item.itemId,
      memo: item.memo,
      tags: item.tags,
      updatedAt: item.updatedAt,
      deleted: item.deletedAt !== null,
    }
  },
  async createNote(memo) {
    const itemId = newItemId()
    const result = await saveNote(itemId, memo, { kind: 'new' }, false)
    if (!result.ok) {
      throw new Error(`予定のノートを作れませんでした (${itemId}: ${result.state?.kind ?? '不明'})`)
    }
    return itemId
  },
  async updateNote(itemId, memo, updatedAt) {
    const result = await saveNote(itemId, memo, { kind: 'at', at: updatedAt }, false)
    if (result.ok) {
      return 'ok'
    }
    return result.state?.kind === 'missing' ? 'missing' : 'conflict'
  },
  async trashNote(itemId) {
    await applyTrashOp('trash', [itemId])
  },
}
