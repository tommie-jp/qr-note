// 暗号化した断片を予定の本文に付けて保存する (docs/140 §4-2)。
//
// ここへ来る時点で断片はもう保存されている。本文の保存に失敗して名前を捨てると
// 書いた内容に辿れなくなるので、競合したら読み直してもう一度だけ足す
import type { Item } from '@/generated/prisma/client'
import { isItemDto } from '@/lib/api/itemDto'
import { noteWritten } from '@/lib/client/invalidate'
import { noteCache } from '@/lib/client/noteStore'
import { formatBase } from '@/lib/editor/saveBase'
import { appendSecret } from '../event/eventSecret'
import { putMemo, type SaveResult } from './saveMemo'

export interface PendingSecret {
  name: string
  label: string
}

export type AttachState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  // 断片は保存できたが本文に付けられなかった。名前を持ったまま付け直せるようにする
  | { kind: 'failed'; pending: PendingSecret; message: string }

const IDLE: AttachState = { kind: 'idle' }

// ノートごとの状態。フォーム (浮かせた枠・タブ) は閉じて作り直されるので、部品の外に持つ。
// 名前を失うと、書いた内容に辿れなくなる
const states = new Map<string, AttachState>()
const listeners = new Set<() => void>()

export function subscribeAttach(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function attachStateOf(itemId: string): AttachState {
  return states.get(itemId) ?? IDLE
}

function setAttachState(itemId: string, state: AttachState): void {
  if (state.kind === 'idle') {
    states.delete(itemId)
  } else {
    states.set(itemId, state)
  }
  listeners.forEach((listener) => listener())
}

export async function attachSecret(itemId: string, item: Item, label: string, name: string): Promise<SaveResult> {
  setAttachState(itemId, { kind: 'saving' })
  const result = await appendAndSave(itemId, item, label, name)
  setAttachState(
    itemId,
    result.kind === 'saved' ? IDLE : { kind: 'failed', pending: { name, label }, message: result.message },
  )
  return result
}

// 競合したら読み直して 1 回だけやり直す
async function appendAndSave(itemId: string, item: Item, label: string, name: string): Promise<SaveResult> {
  const first = await writeAttached(itemId, item, label, name)
  if (first.kind === 'saved' || first.reload !== true) {
    return first
  }
  const latest = await readAgain(itemId)
  return latest === null ? first : writeAttached(itemId, latest, label, name)
}

async function writeAttached(itemId: string, item: Item, label: string, name: string): Promise<SaveResult> {
  const memo = appendSecret(item.memo, label, name)
  if (memo === item.memo) {
    noteWritten(itemId, undefined)
    return { kind: 'saved' }
  }
  const result = await putMemo(itemId, memo, formatBase(item.updatedAt))
  if (result.kind === 'saved') {
    noteWritten(itemId, isItemDto(result.dto) ? result.dto : undefined)
  }
  return result
}

// いまの版。消されていたら null (作り直さない)
async function readAgain(itemId: string): Promise<Item | null> {
  try {
    const { item } = await noteCache.load(itemId, { force: true })
    return item === null || item.deletedAt !== null ? null : item
  } catch (error) {
    console.warn('予定を読み直せませんでした', error)
    return null
  }
}
