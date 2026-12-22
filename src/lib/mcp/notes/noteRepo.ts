// MCP のノートのツールが DB に触る口 (docs/138 §4-4)。noteTools.ts はこれ越しに
// しか触らない。保存は画面と同じ命令 (lib/commands) を通す — 版の照合 (docs/87)・
// 回路図の下描き・公開ページの描き直しが画面から書いたときと揃う
import 'server-only'
import type { Item } from '@/generated/prisma/client'
import { checkpointBeforeOverwrite } from '@/lib/commands/checkpoint'
import { saveNote } from '@/lib/commands/noteCommands'
import { newItemId } from '@/lib/items/itemId'
import { getItem } from '@/lib/items/read'
import { searchItemsPage } from '@/lib/items/search'
import type { NoteRepo, StoredNote } from './noteTools'

function storedNote(item: Item): StoredNote {
  return {
    itemId: item.itemId,
    memo: item.memo,
    tags: item.tags,
    updatedAt: item.updatedAt,
    deleted: item.deletedAt !== null,
    isPublic: item.publicAt !== null,
  }
}

export const noteRepo: NoteRepo = {
  async searchNotes(query, page) {
    const result = await searchItemsPage(query, page)
    return { ...result, notes: result.items.map(storedNote) }
  },
  async getNote(itemId) {
    const item = await getItem(itemId)
    return item === null ? null : storedNote(item)
  },
  async createNote(memo) {
    const itemId = newItemId()
    const result = await saveNote(itemId, memo, { kind: 'new' }, false)
    if (!result.ok) {
      throw new Error(`ノートを作れませんでした (${itemId}: ${result.state?.kind ?? '不明'})`)
    }
    return itemId
  },
  async updateNote(itemId, memo, updatedAt) {
    // モデルの書き換えは利用者が画面で見ていないので、前の版を必ず履歴に残す
    if (!(await checkpointBeforeOverwrite(itemId, memo, `mcp ${itemId}`))) {
      return 'historyFailed'
    }
    const result = await saveNote(itemId, memo, { kind: 'at', at: updatedAt }, false)
    if (result.ok) {
      return 'ok'
    }
    return result.state?.kind === 'missing' ? 'missing' : 'conflict'
  },
}
