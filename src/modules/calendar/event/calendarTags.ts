// カレンダーのタグの釦 (docs/139 段 2)。設定に並べたタグを月の見出し行に釦で出し、
// 押すとそのタグの予定だけにする (検索式を `#タグ` に差し替える)。
// DB にも React にも触らない純関数で、サーバ (設定の検査) と端末 (描く) が共有する
import { parseTagToken } from '@/lib/markdown/tags/tags'
import { EVENT_TAG } from './eventScope'

// 釦に並べられるタグの数。見出し行の 1 行 (iPhone は横に送る) に収まる目安
export const MAX_CALENDAR_TAGS = 8

// 足せるタグ名の長さ (文字)。長い名前 1 つで見出し行が埋まらない目安
export const MAX_CALENDAR_TAG_LENGTH = 20

// 長すぎるか。絵文字などのサロゲートペアも 1 文字と数える
export function isCalendarTagTooLong(tag: string): boolean {
  return [...tag].length > MAX_CALENDAR_TAG_LENGTH
}

// 入力をタグ名にする (先頭の # は付けても付けなくてもよい)。正規化は検索のタグと同じ。
// タグにならない・#予定 (どの予定にも付いている) は null
export function normalizeCalendarTag(raw: string): string | null {
  const name = raw.trim().replace(/^#+/, '')
  const tag = parseTagToken(`#${name}`)
  return tag === null || tag === EVENT_TAG ? null : tag
}

// 保存してよいタグの一覧か (正規化済み・重なりなし・上限まで)
export function isCalendarTagList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_CALENDAR_TAGS &&
    value.every((tag) => typeof tag === 'string' && normalizeCalendarTag(tag) === tag) &&
    new Set(value).size === value.length
  )
}

// 保存値を畳む。読めるタグだけを、重なりを除いて上限まで拾う。
// 長さの上限ができる前に足した長いタグは消さずに残す
export function readCalendarTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  const tags = value.flatMap((x) => {
    const tag = typeof x === 'string' ? normalizeCalendarTag(x) : null
    return tag === null ? [] : [tag]
  })
  return [...new Set(tags)].slice(0, MAX_CALENDAR_TAGS)
}

// いまの検索式に当たる釦。空の式は「すべて」、`#タグ` ちょうどで一覧にあるタグはその釦。
// 手で打った他の式はどれも押されていない (null)
export type ActiveCalendarTag = { kind: 'all' } | { kind: 'tag'; tag: string } | null

export function activeCalendarTag(query: string, tags: readonly string[]): ActiveCalendarTag {
  const q = query.trim()
  if (q === '') {
    return { kind: 'all' }
  }
  const tag = parseTagToken(q)
  return tag !== null && tags.includes(tag) ? { kind: 'tag', tag } : null
}

// 釦が引く検索式 (null は「すべて」)
export function calendarTagQuery(tag: string | null): string {
  return tag === null ? '' : `#${tag}`
}
