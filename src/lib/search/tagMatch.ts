// タグ名を「打った語」で探すときの並べ方 (DB 非依存の純関数)。
// 検索窓の補完 (tagComplete.ts) とタグ一覧の画面 (TagListScreen) が同じ規則を使う。
//
// 途中の一致も拾う — タグ名の頭を覚えていなくても (「可変抵抗」を「抵抗」で)
// 探せるようにするため。ただし前方一致を必ず先に並べる。打ちかけの続きを
// 補う使い方では、頭から合う物が本命だから。

import { normalizeTag } from '@/lib/markdown/tags/tags'
import type { TagCount } from '@/lib/items/read'

const LEADING_MARKERS = /^[#＃]+/

// needle を名前に含む物を、前方一致 → 途中の一致の順で返す。
// それぞれの中では入力の順 (件数の多い順など、呼ぶ側の並び) を保つ。
// needle が空なら全件。needle と名前は正規化済みであること
export function rankTagMatches<T>(
  needle: string,
  items: readonly T[],
  nameOf: (item: T) => string,
): T[] {
  if (needle === '') {
    return [...items]
  }
  const head: T[] = []
  const inner: T[] = []
  for (const item of items) {
    const at = nameOf(item).indexOf(needle)
    if (at === 0) {
      head.push(item)
    } else if (at > 0) {
      inner.push(item)
    }
  }
  return [...head, ...inner]
}

// 入力欄に打たれた文字を、タグ名と比べられる形にそろえる。
// `#抵抗` と打っても `抵抗` と打っても同じに扱う
export function tagNeedle(text: string): string {
  return normalizeTag(text.trim().replace(LEADING_MARKERS, ''))
}

// タグ一覧の絞り込み。text は入力欄の生の文字
export function filterTagCounts(text: string, tags: readonly TagCount[]): TagCount[] {
  return rankTagMatches(tagNeedle(text), tags, (t) => t.tag)
}
