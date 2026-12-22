import { describe, expect, test } from 'vitest'
import { applyEventTags, lockedTags } from './eventTags'

const MEMO = '# 歯医者\n\n#予定 #通院\ndate=2026-12-23\n\n保険証\n'

describe('applyEventTags (フォームのタグの付け外し、docs/139 段 3)', () => {
  test('足すタグは #予定 の行末に、外すタグだけを抜く', () => {
    expect(applyEventTags(MEMO, ['予定', '通院', '仕事'])).toBe(MEMO.replace('#通院', '#通院 #仕事'))
    expect(applyEventTags(MEMO, ['予定'])).toBe(MEMO.replace(' #通院', ''))
  })

  test('同じタグなら本文は 1 字も変わらない', () => {
    expect(applyEventTags(MEMO, ['通院', '予定'])).toBe(MEMO)
  })

  test('改行コード (CRLF) を保つ', () => {
    const crlf = MEMO.replaceAll('\n', '\r\n')
    expect(applyEventTags(crlf, ['予定', '通院', '仕事'])).toBe(crlf.replace('#通院', '#通院 #仕事'))
  })

  test('#予定 だけの行が無い本文でもタグが付く', () => {
    const memo = '# 会議\n今日の #予定 です\ndate=2026-12-23\n'
    expect(applyEventTags(memo, ['予定', '仕事'])).toBe('# 会議\n#仕事\n今日の #予定 です\ndate=2026-12-23\n')
  })
})

describe('lockedTags (文の中のタグは外せない)', () => {
  test('文の中のタグだけを返す', () => {
    expect(lockedTags(`${MEMO}#仕事 の合間に行く\n`)).toEqual(['仕事'])
    expect(lockedTags(MEMO)).toEqual([])
  })
})
