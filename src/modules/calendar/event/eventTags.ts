// 予定のフォームのタグの付け外し (docs/139 段 3)。DB にも React にも触らない純関数。
// 足す所は #予定 の行、外すのは「タグだけの行」から (lib/markdown/tags/edit.ts)
import { addTagToMemo, removeTagsFromMemo } from '@/lib/markdown/tags/edit'
import { extractTags, parseTagToken } from '@/lib/markdown/tags/tags'
import { EVENT_TAG } from './eventScope'

// #予定 を持つ「タグだけの行」の行末に足す。そういう行が無い・足しても拾えない
// (コードフェンスの中など) ときは一括タグ付けと同じ置き方にする
function addEventTag(memo: string, tag: string): string {
  const lines = memo.split('\n')
  const at = lines.findIndex((line) => {
    const names = line.trim().split(/[\s\u3000]+/).map(parseTagToken)
    return names.includes(EVENT_TAG) && !names.includes(null)
  })
  if (at >= 0) {
    const candidate = lines.map((line, i) => (i === at ? line.replace(/(\r?)$/, ` #${tag}$1`) : line)).join('\n')
    if (extractTags(candidate).includes(tag)) {
      return candidate
    }
  }
  return addTagToMemo(memo, tag)
}

// 本文のタグを wanted (正規化済み) にそろえる。違う分だけ足し外しし、他は触らない
export function applyEventTags(memo: string, wanted: readonly string[]): string {
  const current = extractTags(memo)
  const removed = current.filter((tag) => !wanted.includes(tag))
  const added = wanted.filter((tag) => !current.includes(tag))
  return added.reduce(addEventTag, removed.length === 0 ? memo : removeTagsFromMemo(memo, removed))
}

// 文の中に書いたタグ (「#仕事 の打ち合わせ」など) はフォームから外せない (文を壊さない)
export function lockedTags(memo: string): string[] {
  return extractTags(removeTagsFromMemo(memo, extractTags(memo)))
}
