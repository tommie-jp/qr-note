// 「いいねを上に」を端末で持つ (docs/136-いいね計画.md §2)。
//
// 正本は cookie (prefs/likedFirst.ts)。並べるのはサーバ (ORDER BY) なので、
// 端末が持つのは並び順のメニューのチェックに出す値だけ。切り替えたら
// サーバに cookie を書かせ、一覧と前後ナビの控えを古くして取り直させる
import 'client-only'
import { createExternalStore } from '@/lib/prefs/externalStore'
import { DEFAULT_LIKED_FIRST, readLikedFirstFrom } from '@/lib/prefs/likedFirst'
import { apiSend } from './api'
import { listOrderChanged } from './invalidate'

const store = createExternalStore<boolean>({
  initial: () => readLikedFirstFrom(document.cookie),
  serverSnapshot: DEFAULT_LIKED_FIRST,
})

export function useLikedFirst(): boolean {
  return store.useStore()
}

// 保存の列。**1 本ずつ送る** — 続けて押すと PUT が並んで飛び、届く順が入れ替わると
// cookie (先に押した値) とチェック (後に押した値) が食い違う
let saving: Promise<void> = Promise.resolve()

// 押した瞬間にチェックを倒し、保存できなければ戻して投げる
export function setLikedFirst(likedFirst: boolean): Promise<void> {
  const previous = store.get()
  store.set(likedFirst)
  const save = saving.then(async () => {
    try {
      await apiSend('PUT', '/api/settings/liked-first', { likedFirst })
    } catch (error) {
      store.set(previous)
      throw error
    }
    listOrderChanged()
  })
  // 列は失敗しても次を流す (失敗は呼んだ側へ save で伝わる)
  saving = save.catch(() => {})
  return save
}
