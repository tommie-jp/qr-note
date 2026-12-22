// MCP の予定ツールが DB に触る口 (docs/138 §4-3)。tools.ts はこれ越しにしか
// 触らない。保存・ゴミ箱は画面と同じ命令 (lib/commands) を通す — 版の照合
// (docs/87)・git 履歴・公開ページの描き直しが画面から書いたときと揃う。読み書きは
// ノートのツールと同じ口 (書き換える前の本文を履歴に残す)
import 'server-only'
import { applyTrashOp } from '@/lib/commands/bulkCommands'
import { noteRepo } from '@/lib/mcp/notes/noteRepo'
import { loadEventsBetween } from '../api/calendarQuery'
import type { CalendarRepo } from './tools'

export const calendarRepo: CalendarRepo = {
  listEvents: loadEventsBetween,
  getNote: noteRepo.getNote,
  createNote: noteRepo.createNote,
  updateNote: noteRepo.updateNote,
  async trashNote(itemId) {
    await applyTrashOp('trash', [itemId])
  },
}
