import { describe, expect, test } from 'vitest'
import {
  allSecretNames,
  allSecretNotations,
  findSecretNotation,
  isValidSecretName,
  removeSecretNotations,
  secretAtCursor,
  secretLabel,
  secretNameFromUrl,
  secretNotation,
  secretNotationRanges,
  secretToolbarLabel,
  secretUrl,
} from './secrets'

const NAME = '0123abcd-4567-89ab-cdef-0123456789ab'
const OTHER = 'fedcba98-7654-3210-fedc-ba9876543210'

describe('isValidSecretName', () => {
  test('accepts a bare lowercase UUID', () => {
    expect(isValidSecretName(NAME)).toBe(true)
  })

  test('rejects a name with an extension (画像名と取り違えない)', () => {
    expect(isValidSecretName(`${NAME}.png`)).toBe(false)
  })

  test('rejects traversal and uppercase', () => {
    expect(isValidSecretName('../../etc/passwd')).toBe(false)
    expect(isValidSecretName(NAME.toUpperCase())).toBe(false)
  })
})

describe('secretNotation', () => {
  test('builds the image-style notation used in memo', () => {
    expect(secretNotation('銀行パスワード', NAME)).toBe(
      `![銀行パスワード](${secretUrl(NAME)})`,
    )
  })

  test('strips brackets and newlines that would break the notation', () => {
    expect(secretLabel('a[b]c\nd')).toBe('abcd')
  })

  test('falls back to a default label when empty', () => {
    expect(secretLabel('   ')).toBe('シークレット')
  })
})

describe('secretNameFromUrl', () => {
  test('reads the name from a secret url', () => {
    expect(secretNameFromUrl(secretUrl(NAME))).toBe(NAME)
  })

  test('ignores image urls', () => {
    expect(secretNameFromUrl(`/api/images/${NAME}.png`)).toBe(null)
  })

  test('ignores a malformed name (本文から拾った文字列を信じない)', () => {
    expect(secretNameFromUrl('/api/secrets/not-a-uuid')).toBe(null)
  })
})

describe('allSecretNotations', () => {
  test('名前とラベルを出現順・重複なしで返す (同じ名前は最初のラベル)', () => {
    const memo = [
      `![銀行](/api/secrets/${NAME})`,
      `![](/api/secrets/${OTHER})`,
      `![控え](/api/secrets/${NAME})`,
      '![写真](/api/images/abc.webp)',
    ].join('\n')

    expect(allSecretNotations(memo)).toEqual([
      { name: NAME, label: '銀行' },
      { name: OTHER, label: 'シークレット' },
    ])
  })

  test('コードの中の記法は拾わない', () => {
    const memo = `\`![x](/api/secrets/${NAME})\`\n\`\`\`\n![y](/api/secrets/${OTHER})\n\`\`\``

    expect(allSecretNotations(memo)).toEqual([])
  })
})

describe('allSecretNames', () => {
  test('collects names in first-seen order without duplicates', () => {
    const memo = [
      `住所は ![住所](${secretUrl(NAME)}) です`,
      `![鍵](${secretUrl(OTHER)})`,
      `再掲 ![住所](${secretUrl(NAME)})`,
    ].join('\n')
    expect(allSecretNames(memo)).toEqual([NAME, OTHER])
  })

  test('ignores references inside code fences (markdown/tags/tags.ts と同じ流儀)', () => {
    const memo = ['```', `![x](${secretUrl(NAME)})`, '```'].join('\n')
    expect(allSecretNames(memo)).toEqual([])
  })

  test('returns empty for a memo with no secrets', () => {
    expect(allSecretNames('ただの本文 ![写真](/api/images/x.png)')).toEqual([])
  })
})

describe('secretAtCursor', () => {
  const notation = secretNotation('住所', NAME)
  const doc = `前 ${notation} 後`
  const start = doc.indexOf(notation)

  test('finds the secret the cursor sits in', () => {
    const hit = secretAtCursor(doc, start + 3)
    expect(hit).toEqual({
      name: NAME,
      label: '住所',
      from: start,
      to: start + notation.length,
    })
  })

  test('includes both edges (記法の直後でも掴める)', () => {
    expect(secretAtCursor(doc, start)?.name).toBe(NAME)
    expect(secretAtCursor(doc, start + notation.length)?.name).toBe(NAME)
  })

  test('returns null outside the notation', () => {
    expect(secretAtCursor(doc, 0)).toBe(null)
    expect(secretAtCursor(doc, doc.length)).toBe(null)
  })

  test('ignores plain images', () => {
    expect(secretAtCursor('![写真](/api/images/a.png)', 3)).toBe(null)
  })
})

describe('secretToolbarLabel', () => {
  const notation = secretNotation('住所', NAME)
  const doc = `前 ${notation} 後`
  const start = doc.indexOf(notation)

  test('says 編集 while the cursor sits on a secret', () => {
    expect(secretToolbarLabel(doc, start + 3)).toBe('秘密を編集')
  })

  test('says 秘密 elsewhere (新規挿入になる)', () => {
    expect(secretToolbarLabel(doc, 0)).toBe('秘密')
    expect(secretToolbarLabel('ただの本文', 2)).toBe('秘密')
  })
})

describe('secretNotationRanges', () => {
  test('returns every notation range (置換から守る範囲)', () => {
    const first = secretNotation('住所', NAME)
    const second = secretNotation('鍵', OTHER)
    const doc = `前 ${first} 中 ${second} 後`
    expect(secretNotationRanges(doc)).toEqual([
      { from: doc.indexOf(first), to: doc.indexOf(first) + first.length },
      { from: doc.indexOf(second), to: doc.indexOf(second) + second.length },
    ])
  })

  test('ignores plain images (守るのはシークレットだけ)', () => {
    expect(secretNotationRanges('![写真](/api/images/a.png)')).toEqual([])
  })
})

describe('findSecretNotation', () => {
  test('locates the notation by name (保存後の置換用)', () => {
    const doc = `a\n![旧ラベル](${secretUrl(NAME)})\nb`
    const range = findSecretNotation(doc, NAME)
    expect(range && doc.slice(range.from, range.to)).toBe(
      `![旧ラベル](${secretUrl(NAME)})`,
    )
  })

  test('returns null when the reference is gone (利用者が消した)', () => {
    expect(findSecretNotation('本文だけ', NAME)).toBe(null)
  })
})

describe('removeSecretNotations', () => {
  const A = '0421547b-ee29-4613-a6d4-da0f41f94054'
  const B = 'b1c2d3e4-1111-4222-8333-944455556666'
  const ref = (label: string, name: string) => `![${label}](/api/secrets/${name})`

  test('名指しした参照の行だけを落とし、他の断片は残す', () => {
    const memo = `# 題\n\n${ref('a', A)}\n\n${ref('b', B)}\n`

    expect(removeSecretNotations(memo, [A])).toBe(`# 題\n\n${ref('b', B)}\n`)
  })

  test('行の途中の参照は記法だけを抜く', () => {
    expect(removeSecretNotations(`前 ${ref('a', A)} 後\n`, [A])).toBe('前  後\n')
  })

  test('同じ参照が 2 度あれば両方抜く', () => {
    expect(removeSecretNotations(`${ref('a', A)}\n本文\n${ref('a', A)}\n`, [A])).toBe('本文\n')
  })

  test('CRLF の本文は CRLF のまま', () => {
    expect(removeSecretNotations(`# 題\r\n\r\n${ref('a', A)}\r\n`, [A])).toBe('# 題\r\n')
  })

  test('本文に無い名前なら、そのまま返す', () => {
    const memo = `${ref('b', B)}\n`

    expect(removeSecretNotations(memo, [A])).toBe(memo)
  })

  // コードの中の記法は参照ではない (表示されるのは文字)。書き換えない
  test('コードの中にしか無い記法は触らない', () => {
    const memo = `\`\`\`\n${ref('a', A)}\n\`\`\`\n`

    expect(removeSecretNotations(memo, [A])).toBe(memo)
  })
})

describe('removeSecretNotations (コードの中の記法)', () => {
  const A = '0421547b-ee29-4613-a6d4-da0f41f94054'
  const notation = `![a](/api/secrets/${A})`

  test('参照は抜き、同じ記法を書いたコードブロックとインラインコードは残す', () => {
    const code = `\`\`\`\n${notation}\n\`\`\`\n\n\`${notation}\`\n`

    expect(removeSecretNotations(`${notation}\n\n${code}`, [A])).toBe(code)
  })

  test('同じ行のインラインコードは残す', () => {
    expect(removeSecretNotations(`\`${notation}\` は ${notation}\n`, [A])).toBe(`\`${notation}\` は \n`)
  })
})
