// MCP のツールが本文の構造を読む口 (docs/138 §4-4)。
//
// 1 回の書き込みで同じ本文を何度も調べる (シークレット・外部の画像・図)。解析は
// 入れ子の深い本文だと 1 回に数秒かかるので、直近の本文の木を覚えておく。
// 木は読むだけで、書き換えない
import type { Root } from 'mdast'
import { visit } from 'unist-util-visit'
import type { Fence } from '../../markdown/extractFences'
import { createNoteParser } from '../../markdown/parser'

// 画面の描き方と同じ読み方 (表・折りたたみ・数式も読む)
const PARSER = createNoteParser()
// 書き換える前・後と、足す分
const KEPT_TREES = 4
const trees = new Map<string, Root>()

export function parseNote(memo: string): Root {
  const known = trees.get(memo)
  if (known !== undefined) {
    return known
  }
  const tree = PARSER.parse(memo) as Root
  trees.set(memo, tree)
  if (trees.size > KEPT_TREES) {
    trees.delete(trees.keys().next().value as string)
  }
  return tree
}

// 言語名の付いたフェンスを本文の順で返す (source は trim 済み)
export function fencesIn(memo: string): Fence[] {
  const fences: Fence[] = []
  visit(parseNote(memo), 'code', (node) => {
    if (typeof node.lang === 'string') {
      fences.push({ lang: node.lang, source: node.value.trim() })
    }
  })
  return fences
}
