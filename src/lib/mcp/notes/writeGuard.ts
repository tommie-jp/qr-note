// MCP が本文を書き込む前に必ず通す確かめ (docs/138 §4-4)。ノートと予定の両方の
// 書くツールが使う。純関数。
//
//   1. 解析に時間のかかりすぎる本文を、**解析の前に**断る
//   2. シークレット (暗号化した内容) の参照が失われないこと
//   3. 外部のサイトを読みに行く画像・図を足させない — ノートや Web の文章に
//      仕込まれた指示に従った書き込みが、開いただけで内容を外へ送るのを防ぐ
import type { Root } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { externalThumbs } from '../../images/externalThumbs'
import { MERMAID_LANG, QUIZ_LANG } from '../../markdown/fenceLanguages'
import { MAX_TEXT_LENGTH } from '../../validation'
import { parseQuiz } from '../../vocab/quizParse'
import { ToolError } from '../types'
import { assertKeepsSecrets, imageUrls } from './noteText'
import { fencesIn, parseNote } from './parsed'

// 解析の時間は「入れ子の深さ × 行数」で伸びる (`:::` を並べた 1 万字で 29 秒)。
// 深さの元になる 2 つを数で抑える。どちらも、前の本文より増やすときだけ断る
export const MAX_DIRECTIVES = 50
export const MAX_CONTAINER_MARKS = 16

// `:::name` の行 (引用やリストの中も)
const DIRECTIVE_LINE = /^[ \t>*+\-\d.)]*:{3,}[ \t]*[^\s:]/gm
// 行の頭に並ぶ引用とリストの印
const CONTAINER_PREFIX = /^(?:[ \t]*(?:>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t])))+/gm
const CONTAINER_MARK = />|[-*+]|\d+[.)]/g

const directivesOf = (memo: string): number => memo.match(DIRECTIVE_LINE)?.length ?? 0

const deepestMarksOf = (memo: string): number =>
  (memo.match(CONTAINER_PREFIX) ?? []).reduce(
    (deepest, prefix) => Math.max(deepest, prefix.match(CONTAINER_MARK)?.length ?? 0),
    0,
  )

function assertParsable(before: string, after: string): void {
  if (after.length > MAX_TEXT_LENGTH) {
    throw new ToolError(`本文が長すぎます (${MAX_TEXT_LENGTH} 文字まで)`)
  }
  if (directivesOf(after) > Math.max(MAX_DIRECTIVES, directivesOf(before))) {
    throw new ToolError(`\`:::\` の囲みは 1 つのノートに ${MAX_DIRECTIVES} 個までです`)
  }
  if (deepestMarksOf(after) > Math.max(MAX_CONTAINER_MARKS, deepestMarksOf(before))) {
    throw new ToolError(`引用とリストの入れ子は ${MAX_CONTAINER_MARKS} 段までです`)
  }
}

// 問題文は本文と別の読み方で描かれる (components/quiz/QuizMarkdown.tsx)
const QUIZ_PARSER = unified().use(remarkParse).use(remarkGfm).use(remarkMath).freeze()

function quizImageUrls(source: string): string[] {
  const quiz = parseQuiz(source)
  if ('error' in quiz) {
    return []
  }
  return [quiz.question, ...quiz.choices, quiz.explanation ?? ''].flatMap((part) =>
    imageUrls(QUIZ_PARSER.parse(part) as Root),
  )
}

// 自分のサイトの中を指す URL (/api/images/… など) かを確かめるための仮の土台
const OWN_ORIGIN = 'https://self.invalid'

function isExternal(url: string): boolean {
  try {
    return new URL(url, OWN_ORIGIN).origin !== OWN_ORIGIN
  } catch {
    return true
  }
}

const fencesOf = (memo: string, lang: string): string[] =>
  fencesIn(memo).flatMap((fence) => (fence.lang === lang ? [fence.source] : []))

// 本文が画像として読みに行く外部の URL
function externalImages(memo: string): Set<string> {
  if (!memo.includes('![')) {
    return new Set()
  }
  const shown = [...imageUrls(parseNote(memo)), ...fencesOf(memo, QUIZ_LANG).flatMap(quizImageUrls)]
  // 一覧のサムネは別の拾い方 (正規表現) をするので、そちらも見る
  const thumbs = externalThumbs(memo, Number.MAX_SAFE_INTEGER).map((thumb) => thumb.url)
  return new Set([...shown.filter(isExternal), ...thumbs])
}

// mermaid は図の指定 (画像の形・CSS) で URL を読みに行ける。書き方が多いので、
// 読みに行く指定 (`img:`・`url(` など) と、外部の URL を作れる字 (`//`・
// `http:`・`\`・字の番号指定) を丸ごと断る
const REMOTE_IN_MERMAID =
  /\/\/|\\|&#|&sol;|#(?:\d+|x[0-9a-f]+|sol);|https?:(?=\S)|\bimg["']?\s*:|url\s*\(|@import|image-set/i
// URL の解釈はタブと改行を読み飛ばすので、除いてから調べる
const isRemoteMermaid = (code: string): boolean => REMOTE_IN_MERMAID.test(code.replace(/[\t\r\n]/g, ''))

function assertNoNewExternal(before: string, after: string): void {
  const oldImages = externalImages(before)
  if ([...externalImages(after)].some((url) => !oldImages.has(url))) {
    throw new ToolError(
      '外部のサイトの画像は、ここからは足せません (ノートを開くと外へ通信が出るため)。' +
        'リンク [題](URL) にするか、QR ノートの編集画面で貼ってください',
    )
  }
  const oldDiagrams = new Set(fencesOf(before, MERMAID_LANG))
  if (fencesOf(after, MERMAID_LANG).some((code) => !oldDiagrams.has(code) && isRemoteMermaid(code))) {
    throw new ToolError('mermaid の図には、外部の URL と \\ を書けません (図を描くときに外へ通信が出ることがあるため)')
  }
}

export function assertSafeBody(before: string, after: string): void {
  assertParsable(before, after)
  assertKeepsSecrets(before, after)
  assertNoNewExternal(before, after)
}
