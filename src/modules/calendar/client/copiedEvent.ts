// 日の一覧の ︙ の「予定をコピー」で控えた予定 (docs/126 §1-40)。
//
// 控えるのはノートの id と題名だけ (端末ごと、localStorage)。本文はペーストの時点で
// 読むので、コピーした後に直した中身も写る。ペーストしても控えは消さない (何度でも貼れる)。
// 見出しの「ペースト」の釦の有無が変わるので購読できるようにする (別タブの storage も拾う)
import { useSyncExternalStore } from 'react'

const STORAGE_KEY = 'qr-calendar-copied-event'

export interface CopiedEvent {
  itemId: string
  title: string
}

const listeners = new Set<() => void>()
// 同じ値なら同じ物を返す (useSyncExternalStore が描き直しを繰り返さないように)
let cachedRaw: string | null = null
let cachedValue: CopiedEvent | null = null

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    // プライベートブラウズなどで読めないときは「控え無し」
    return null
  }
}

function parse(raw: string | null): CopiedEvent | null {
  if (raw === null) {
    return null
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (
      typeof value === 'object' &&
      value !== null &&
      typeof (value as CopiedEvent).itemId === 'string' &&
      typeof (value as CopiedEvent).title === 'string'
    ) {
      return { itemId: (value as CopiedEvent).itemId, title: (value as CopiedEvent).title }
    }
  } catch {
    // 壊れた値は控え無しとして扱う
  }
  return null
}

function snapshot(): CopiedEvent | null {
  const raw = readRaw()
  if (raw !== cachedRaw) {
    cachedRaw = raw
    cachedValue = parse(raw)
  }
  return cachedValue
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      listener()
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

// 控えに書く。書けなければ利用者に見せる文を返す
export function copyEvent(event: CopiedEvent): string | null {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(event))
  } catch {
    return 'コピーできませんでした (この端末の保存領域に書けません)'
  }
  for (const listener of listeners) {
    listener()
  }
  return null
}

export function useCopiedEvent(): CopiedEvent | null {
  return useSyncExternalStore(subscribe, snapshot, () => null)
}
