// 動画を繰り返し再生するかを端末に覚える (docs/134-動画リピート計画.md §2-1)。
//
// **端末で 1 つ**にして、本文の添付動画・外部動画・ビューアのすべてに効かせる。
// 動画ごとに覚えると、どの動画かの鍵を持ち回る手間に見合わない。
// 端末ごとにするのは送り間隔・スキャン音量と同じ判断 (見方の好みは端末に付く)。
//
// 既定は OFF (これまでの挙動)。読み書きの例外の扱いは prefs/storagePref.ts

import 'client-only'
import { createExternalStore } from './externalStore'
import { browserStorage, defineBooleanPref, type PrefStorage } from './storagePref'

export const VIDEO_LOOP_STORAGE_KEY = 'qr-search:video-loop'

export const VIDEO_LOOP_DEFAULT = false

const VIDEO_LOOP_PREF = defineBooleanPref(VIDEO_LOOP_STORAGE_KEY, VIDEO_LOOP_DEFAULT)

export function parseVideoLoopPref(raw: string | null): boolean {
  return VIDEO_LOOP_PREF.parse(raw)
}

export function loadVideoLoopPref(storage: PrefStorage | null | undefined): boolean {
  return VIDEO_LOOP_PREF.load(storage)
}

export function saveVideoLoopPref(
  storage: PrefStorage | null | undefined,
  enabled: boolean,
): void {
  VIDEO_LOOP_PREF.save(storage, enabled)
}

// 以下、購読の口 (prefs/slideshowInterval.ts と同じ形)。サーバ描画では既定。
// 開いているほかの動画にも、切り替えたその場で効く
const loopStore = createExternalStore<boolean>({
  initial: () => loadVideoLoopPref(browserStorage()),
  serverSnapshot: VIDEO_LOOP_DEFAULT,
})

export function setVideoLoop(enabled: boolean): void {
  // 覚えられなくても、その場の切り替えは効いている
  saveVideoLoopPref(browserStorage(), enabled)
  loopStore.set(enabled)
}

export function useVideoLoop(): boolean {
  return loopStore.useStore()
}
