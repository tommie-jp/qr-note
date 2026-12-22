import { describe, expect, test } from 'vitest'
import { memoSummary } from '@/lib/markdown/memoSummary'
import { allSecretNotations } from '@/lib/secret/secrets'
import { appendSecret } from './eventSecret'

const NAME = '0193f2c4-1111-7222-8333-944445555666'
const NOTATION = `![予定の内容](/api/secrets/${NAME})`
const MEMO = '# 通院\n\n#予定\ndate=2026-12-23\n'

describe('appendSecret', () => {
  test('appends the notation at the end after a blank line', () => {
    expect(appendSecret(MEMO, '予定の内容', NAME)).toBe(`${MEMO}\n${NOTATION}\n`)
  })

  test('keeps CRLF line endings', () => {
    const memo = MEMO.replaceAll('\n', '\r\n')

    expect(appendSecret(memo, '予定の内容', NAME)).toBe(`${memo}\r\n${NOTATION}\r\n`)
  })

  test('does not add the same fragment twice', () => {
    const once = appendSecret(MEMO, '予定の内容', NAME)

    expect(appendSecret(once, '予定の内容', NAME)).toBe(once)
  })

  test('leaves the title as it was', () => {
    expect(memoSummary(appendSecret(MEMO, '予定の内容', NAME))).toBe('通院')
  })

  test('inserts under the heading when an unclosed fence would swallow the end', () => {
    const memo = `${MEMO}\n\`\`\`text\nmemo\n`

    const next = appendSecret(memo, '予定の内容', NAME)

    expect(next).toBe(`# 通院\n\n${NOTATION}\n\n#予定\ndate=2026-12-23\n\n\`\`\`text\nmemo\n`)
    expect(allSecretNotations(next)).toEqual([{ name: NAME, label: '予定の内容' }])
  })

  // ```x``` の形の行はフェンスの開始ではない (CommonMark)。開始と数えると後ろの本物を閉じと誤る
  test('does not count a line with inline backticks as a fence opener', () => {
    const memo = `${MEMO}\n\`\`\`x\`\`\`\n\n\`\`\`\nmemo\n`

    const next = appendSecret(memo, '予定の内容', NAME)

    expect(next.startsWith(`# 通院\n\n${NOTATION}\n`)).toBe(true)
  })

  test('writes only the notation into an empty memo', () => {
    expect(appendSecret('', '予定の内容', NAME)).toBe(`${NOTATION}\n`)
  })
})
