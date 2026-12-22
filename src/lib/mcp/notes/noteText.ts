// MCP のノートのツールが本文を組み替える所 (docs/138 §4-4)。純関数。
//
// **シークレット (暗号化した内容) の参照には触らせない。** 本文には参照だけが
// あり、消すと中身を開けなくなる (掃除で消えうる)。Claude には参照を伏せて見せ、
// 書き換えが参照に掛かるときは断る
import type { Nodes, Root } from 'mdast'
import { visit } from 'unist-util-visit'
import { allSecretNames, SECRET_PATH_PREFIX, secretNameFromUrl, secretNotationRanges } from '../../secret/secrets'
import { ToolError } from '../types'
import { parseNote } from './parsed'

export const SECRET_PLACEHOLDER = '[シークレット]'

export function toLf(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

interface Range {
  readonly from: number
  readonly to: number
}

// 画像記法が画面に出す URL (参照形式 `![a][r]` は定義の先)
export function imageUrls(tree: Root): string[] {
  const definitions = new Map<string, string>()
  visit(tree, 'definition', (node) => {
    // 同じ名前の定義が 2 つあれば、画面は最初の定義を使う
    if (!definitions.has(node.identifier)) {
      definitions.set(node.identifier, node.url)
    }
  })
  const urls: string[] = []
  visit(tree, (node: Nodes) => {
    if (node.type === 'image') {
      urls.push(node.url)
    } else if (node.type === 'imageReference') {
      urls.push(definitions.get(node.identifier) ?? '')
    }
  })
  return urls
}

// シークレットを指すリンク・画像・参照の定義の範囲。手で書いた形
// (題つき・山括弧・参照形式) は、正規表現の secretNotationRanges では拾えない
function linkedRanges(memo: string): Range[] {
  const tree = parseNote(memo)
  const identifiers = new Set<string>()
  visit(tree, 'definition', (node) => {
    if (node.url.includes(SECRET_PATH_PREFIX)) {
      identifiers.add(node.identifier)
    }
  })
  const ranges: Range[] = []
  visit(tree, (node: Nodes) => {
    const isSecret =
      'url' in node
        ? node.url.includes(SECRET_PATH_PREFIX)
        : (node.type === 'imageReference' || node.type === 'linkReference') && identifiers.has(node.identifier)
    const from = node.position?.start.offset
    const to = node.position?.end.offset
    if (isSecret && from !== undefined && to !== undefined) {
      ranges.push({ from, to })
    }
  })
  return ranges
}

const BARE_URL = new RegExp(`${SECRET_PATH_PREFIX}[0-9a-f-]+`, 'gi')

// 解析せずに「シークレットは無い」と言える本文の足切り
const SECRET_HINT = 'secrets'

function mergeRanges(ranges: readonly Range[]): Range[] {
  const merged: Range[] = []
  for (const range of [...ranges].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1)
    if (last !== undefined && range.from < last.to) {
      merged[merged.length - 1] = { from: last.from, to: Math.max(last.to, range.to) }
    } else {
      merged.push(range)
    }
  }
  return merged
}

// 伏せる・書き換えさせない範囲 (重なりはまとめる。前から順)
function secretRanges(memo: string): Range[] {
  if (!memo.includes(SECRET_HINT)) {
    return []
  }
  const bare = [...memo.matchAll(BARE_URL)].map((match) => ({ from: match.index, to: match.index + match[0].length }))
  return mergeRanges([...secretNotationRanges(memo), ...linkedRanges(memo), ...bare])
}

export function redactSecrets(memo: string): string {
  return secretRanges(memo).reduceRight(
    (rest, { from, to }) => rest.slice(0, from) + SECRET_PLACEHOLDER + rest.slice(to),
    memo,
  )
}

// Claude が書いてよい字か。参照の書き足しと、伏せ字の写しを断る
export function assertWritableText(text: string): void {
  if (text.includes(SECRET_PATH_PREFIX) || text.includes(SECRET_PLACEHOLDER)) {
    throw new ToolError('シークレット (暗号化した部分) はここからは書けません。QR ノートの編集画面で操作してください')
  }
}

// 画面で暗号化した部分として出る参照 (コードの中は字として出るだけ)
function shownSecretNames(memo: string): string[] {
  if (!memo.includes(SECRET_HINT)) {
    return []
  }
  return imageUrls(parseNote(memo)).flatMap((url) => secretNameFromUrl(url) ?? [])
}

// 書き換えた後も、前の本文の参照がすべて参照のまま残ること。手前でコードの区切りを
// 開くと、参照がコードの中に入って参照でなくなる。**2 通りで見る** — 画面の描き方
// (解析した木) と、中身の掃除が数える方 (allSecretNames) は読み方が少し違う
export function assertKeepsSecrets(before: string, after: string): void {
  for (const namesOf of [shownSecretNames, allSecretNames]) {
    const kept = new Set(namesOf(after))
    if (!namesOf(before).every((name) => kept.has(name))) {
      throw new ToolError('この書き換えではシークレット (暗号化した部分) の参照が失われます')
    }
  }
}

// 本文の末尾に、1 行あけて足す
export function appendBlock(memo: string, text: string): string {
  const head = memo.replace(/\n+$/, '')
  const body = text.replace(/^\n+/, '').trimEnd()
  return head === '' ? `${body}\n` : `${head}\n\n${body}\n`
}

function positionsOf(memo: string, part: string): number[] {
  const found: number[] = []
  for (let at = memo.indexOf(part); at !== -1; at = memo.indexOf(part, at + 1)) {
    found.push(at)
  }
  return found
}

// 見つからないときと、参照の中にしか無いときは、同じ文を返す (違うと、伏せた
// 中身を 1 字ずつ当てられる)
const NOT_FOUND =
  'old_text が本文に見つかりません (暗号化した部分は書き換えられません)。get_note で今の本文を確かめてください'

// oldText が 1 か所だけにあるときに置き換える。参照の中の一致は数えない
export function replaceOnce(memo: string, oldText: string, newText: string): string {
  const secrets = secretRanges(memo)
  const free = positionsOf(memo, oldText).filter(
    (at) => !secrets.some((s) => at < s.to && at + oldText.length > s.from),
  )
  if (free.length === 0) {
    throw new ToolError(NOT_FOUND)
  }
  if (free.length > 1) {
    throw new ToolError(`old_text が ${free.length} か所にあります。前後の行を足して 1 か所に絞ってください`)
  }
  // String.replace は使わない (new_text の $ が記号として解かれる)
  return memo.slice(0, free[0]) + newText + memo.slice(free[0] + oldText.length)
}
