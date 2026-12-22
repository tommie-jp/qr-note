// 予定の内容を暗号化して付ける (docs/140 §4-1)。DB にも React にも触らない純関数。
//
// 予定の本文に足すのはシークレット断片の参照 1 行だけ。中身は断片の側にあり、
// ここは読まない
import { joinLines, newlineOf, splitLines } from '@/lib/markdown/memoLines'
import { allSecretNames, removeSecretNotations, secretNotation } from '@/lib/secret/secrets'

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

// 断片の参照を本文からすべて抜く (予定のコピー。docs/140 §4-4)
export function removeSecrets(memo: string): string {
  return removeSecretNotations(memo, allSecretNames(memo))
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
