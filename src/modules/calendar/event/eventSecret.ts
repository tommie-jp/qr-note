// 予定の内容を暗号化して付ける (docs/140 §4-1)。DB にも React にも触らない純関数。
//
// 予定の本文に足すのはシークレット断片の参照 1 行だけ。中身は断片の側にあり、
// ここは読まない
import { joinLines, newlineOf, splitLines } from '@/lib/markdown/memoLines'
import { allSecretNames, findSecretNotation, secretNotation } from '@/lib/secret/secrets'

const HEADING = /^#(\s|$)/
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})(.*)$/

// 閉じていないコードフェンスがあるか。表示 (CommonMark) は文末までをコードにする。
// 参照を拾う側の stripCode は閉じた組しか落とさないので、ここで別に見る
function endsInsideFence(memo: string): boolean {
  let open: string | null = null
  for (const line of splitLines(memo)) {
    const match = FENCE_LINE.exec(line)
    if (match === null) {
      continue
    }
    const [, marker, rest] = match
    if (open === null) {
      // ```x``` のような行はフェンスの開始ではない (CommonMark)
      open = marker[0] === '`' && rest.includes('`') ? null : marker
    } else if (marker[0] === open[0] && marker.length >= open.length && rest.trim() === '') {
      open = null
    }
  }
  return open !== null
}

// 本文に断片の参照を足す。もう付いていれば、そのまま返す。
//
// ふつうは末尾。閉じていないコードフェンスがあると末尾はコードの中になり、
// 参照として読まれないので、そのときは題名の行の下に入れる
export function appendSecret(memo: string, label: string, name: string): string {
  if (allSecretNames(memo).includes(name)) {
    return memo
  }
  const notation = secretNotation(label, name)
  if (endsInsideFence(memo)) {
    return insertUnderHeading(memo, notation)
  }
  const newline = newlineOf(memo)
  const body = memo.replace(/(\r?\n)+$/, '')
  return body === '' ? `${notation}${newline}` : `${body}${newline}${newline}${notation}${newline}`
}

function withoutNotation(line: string, name: string): string {
  const hit = findSecretNotation(line, name)
  return hit === null ? line : withoutNotation(line.slice(0, hit.from) + line.slice(hit.to), name)
}

// 断片の参照を本文から抜く (予定のコピー。docs/140 §4-4)。参照だけの行は行ごと落とし、
// 抜いた所の前後の空行は重ねない
export function removeSecrets(memo: string): string {
  const names = allSecretNames(memo)
  if (names.length === 0) {
    return memo
  }
  const kept: string[] = []
  let dropped = false
  for (const line of splitLines(memo)) {
    const next = names.reduce(withoutNotation, line)
    const isEmptied = next !== line && next.trim() === ''
    if (isEmptied || (dropped && next === '' && kept[kept.length - 1] === '')) {
      dropped = true
      continue
    }
    dropped = false
    kept.push(next)
  }
  return joinLines(kept, memo)
}

function insertUnderHeading(memo: string, notation: string): string {
  const lines = splitLines(memo)
  const first = lines.findIndex((line) => line.trim() !== '')
  const at = first >= 0 && HEADING.test(lines[first]) ? first + 1 : 0
  const before = at === 0 ? [] : [...lines.slice(0, at), '']
  const rest = lines.slice(at)
  const after = rest[0] === '' ? rest : ['', ...rest]
  return joinLines([...before, notation, ...after], memo)
}
