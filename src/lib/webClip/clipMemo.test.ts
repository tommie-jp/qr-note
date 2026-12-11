import { describe, expect, test } from 'vitest'
import { memoSummary } from '@/lib/markdown/memoSummary'
import { extractTags } from '@/lib/markdown/tags/tags'
import {
  buildClipMemo,
  cleanClipSource,
  cleanClipTitle,
  MAX_CLIP_SOURCE_LENGTH,
  MAX_CLIP_TITLE_LENGTH,
} from './clipMemo'

const IMAGE = '/api/images/0193a0b0-0000-7000-8000-000000000000.jpg'

describe('cleanClipTitle', () => {
  test('文字列でなければ null', () => {
    expect(cleanClipTitle(undefined)).toBeNull()
    expect(cleanClipTitle(null)).toBeNull()
    expect(cleanClipTitle(42)).toBeNull()
  })

  test('空白だけなら null', () => {
    expect(cleanClipTitle(' \n\t　')).toBeNull()
  })

  test('改行と制御文字を空白 1 つにまとめ、前後を落とす', () => {
    expect(cleanClipTitle('  上\r\n\n下\u0000\u2028末  ')).toBe('上 下 末')
  })

  test('Markdown の記号は似た形の別の文字に置き換える (見出し・リンク・画像にならない)', () => {
    expect(cleanClipTitle('# 見出し [リンク](x) ![図](y) *強調* `c` ~~s~~')).toBe(
      '♯ 見出し ［リンク］(x) ！［図］(y) ＊強調＊ ｀c｀ ～～s～～',
    )
  })

  test('HTML のタグも文字のまま出す', () => {
    expect(cleanClipTitle('<img src=x onerror=alert(1)>&amp;')).toBe(
      '＜img src꞊x onerror꞊alert(1)＞＆amp;',
    )
  })

  test('バックスラッシュを残さない (一覧の要約は打ち消しを外さないため)', () => {
    expect(cleanClipTitle(String.raw`a\b \# c`)).toBe('a＼b ＼♯ c')
  })

  test('題の中の #語・＃語 はタグにならない', () => {
    const title = cleanClipTitle('ユーザー on X: "新作 #イラスト ＃art" / X') ?? ''
    expect(extractTags(title)).toEqual([])
    expect(title).toBe('ユーザー on X: "新作 ♯イラスト ♯art" / X')
  })

  test('key=value・key＝value だけの題はプロパティ行にならない', () => {
    expect(cleanClipTitle('hFE=208 Vf＝700mV')).toBe('hFE꞊208 Vf꞊700mV')
  })

  test('独自記法 (答え隠し・文字の色・数式) の記号も置き換える', () => {
    expect(cleanClipTitle('||答え|| {red:赤} $x$')).toBe('｜｜答え｜｜ ｛red:赤｝ ＄x＄')
  })

  test('行頭のリスト・番号・折りたたみの記号を置き換える', () => {
    expect(cleanClipTitle('- 項目')).toBe('－ 項目')
    expect(cleanClipTitle('+ 項目')).toBe('＋ 項目')
    expect(cleanClipTitle('12. 番号')).toBe('12． 番号')
    expect(cleanClipTitle('3) 番号')).toBe('3） 番号')
    expect(cleanClipTitle(':::details 題')).toBe('：::details 題')
  })

  test('行の途中の - . : ) はそのまま', () => {
    expect(cleanClipTitle('a - b. c: d)')).toBe('a - b. c: d)')
  })

  test('長すぎる題は文字 (コードポイント) の数で切る', () => {
    const title = cleanClipTitle('😀'.repeat(MAX_CLIP_TITLE_LENGTH + 10))
    expect(Array.from(title ?? '')).toHaveLength(MAX_CLIP_TITLE_LENGTH)
  })

  test('とても長い題も、先に切ってから処理する (全体を正規表現に掛けない)', () => {
    const title = cleanClipTitle('#'.repeat(5_000_000))
    expect(Array.from(title ?? '')).toHaveLength(MAX_CLIP_TITLE_LENGTH)
  })
})

describe('cleanClipSource', () => {
  test('http / https の URL は正規化して返す', () => {
    expect(cleanClipSource('https://x.com/user/status/123')).toBe('https://x.com/user/status/123')
    expect(cleanClipSource('http://example.com/a b')).toBe('http://example.com/a%20b')
  })

  test('http / https 以外は null', () => {
    expect(cleanClipSource('javascript:alert(1)')).toBeNull()
    expect(cleanClipSource('data:text/html,x')).toBeNull()
    expect(cleanClipSource('file:///etc/passwd')).toBeNull()
    expect(cleanClipSource('chrome-extension://abc/x.html')).toBeNull()
  })

  test('URL として読めなければ null', () => {
    expect(cleanClipSource('not a url')).toBeNull()
    expect(cleanClipSource('')).toBeNull()
    expect(cleanClipSource(undefined)).toBeNull()
  })

  test('資格情報を含む URL は null (本文に残さない)', () => {
    expect(cleanClipSource('https://user:pass@example.com/')).toBeNull()
  })

  test('長すぎる URL は null', () => {
    const long = `https://example.com/${'a'.repeat(MAX_CLIP_SOURCE_LENGTH)}`
    expect(cleanClipSource(long)).toBeNull()
  })

  test('山括弧は残らない (<…> の自動リンクから抜け出せない)', () => {
    const source = cleanClipSource('https://example.com/<b>?q=<i>#<u>')
    expect(source).not.toBeNull()
    expect(source).not.toMatch(/[<>\s]/)
  })
})

describe('buildClipMemo', () => {
  test('題・画像・出典の順に、空行で区切って並べる', () => {
    expect(
      buildClipMemo({ title: '題', source: 'https://x.com/u/status/1', imageUrl: IMAGE }),
    ).toBe(`題\n\n![](${IMAGE})\n\n出典: <https://x.com/u/status/1>\n`)
  })

  test('題が無ければ画像から始める', () => {
    expect(buildClipMemo({ title: null, source: 'https://a.example/', imageUrl: IMAGE })).toBe(
      `![](${IMAGE})\n\n出典: <https://a.example/>\n`,
    )
  })

  test('出典が無ければ出典の行を出さない', () => {
    expect(buildClipMemo({ title: '題', source: null, imageUrl: IMAGE })).toBe(
      `題\n\n![](${IMAGE})\n`,
    )
  })

  test('一覧の要約には題がそのまま出る (記号が化けない・答え隠しで消えない)', () => {
    const title = cleanClipTitle('# 新作 ||答え|| {red:赤} [a](b) *x*')
    const memo = buildClipMemo({ title, source: null, imageUrl: IMAGE })
    expect(memoSummary(memo)).toBe('♯ 新作 ｜｜答え｜｜ ｛red:赤｝ ［a］(b) ＊x＊')
  })
})
