import { describe, expect, test } from 'vitest'
import {
  THUMB_SIZE_CLASS,
  extraThumbClass,
  hasRowText,
  ROW_THUMB_MAX,
  rowDate,
  rowFace,
  rowHeightRem,
  rowPreview,
  rowSizeOf,
  rowSkipOffscreenClass,
  rowTintClass,
  rowTitle,
  showsRowTags,
  stretchedLinkClass,
} from './itemRowDecor'
import type { RowFields } from '@/lib/prefs/listDisplay'

const NONE: RowFields = { img: false, date: false, tags: false, body: false }
const fields = (on: Partial<RowFields>): RowFields => ({ ...NONE, ...on })

const IMAGE = '0421547b-ee29-4613-a6d4-da0f41f94054.jpg'
const VIDEO = '0421547b-ee29-4613-a6d4-da0f41f94054.mp4'
// 回路図の SVG の hash (docs/124 §1)
const SVG = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

const memoNote = (memo: string) => ({ memo })

describe('rowTitle', () => {
  test('本文の 1 行目を要約して見出しにする', () => {
    // Act
    const title = rowTitle(memoNote('# BJT NPN\n本文'))

    // Assert
    expect(title).toEqual({ kind: 'plain', text: 'BJT NPN' })
  })

  test('見出しが空なら当たり判定のために代わりの文字を置く', () => {
    // Act / Assert
    expect(rowTitle(memoNote(''))).toEqual({ kind: 'plain', text: '(空のノート)' })
  })

  test('mathTitle があれば KaTeX の HTML を優先する', () => {
    // Act / Assert
    expect(rowTitle(memoNote('$E=100$'), '<span class="katex">E</span>')).toEqual({
      kind: 'math',
      html: '<span class="katex">E</span>',
    })
  })

  test('mathTitle が空文字なら素の見出しに落とす', () => {
    // Act / Assert
    expect(rowTitle(memoNote('抵抗'), '')).toEqual({ kind: 'plain', text: '抵抗' })
  })
})

describe('rowPreview / hasRowText', () => {
  test('1 行目を除いた本文をプレビューにする', () => {
    // Act
    const preview = rowPreview(memoNote('USB充電器\n#usb\n出力は 5V 3A'))

    // Assert
    expect(preview).toEqual({ kind: 'plain', text: '出力は 5V 3A' })
    expect(hasRowText(preview)).toBe(true)
  })

  test('mathPreview があれば KaTeX の HTML を出す', () => {
    // Act
    const preview = rowPreview(memoNote('題\n$I=E/R$'), '<span>I</span>')

    // Assert
    expect(preview).toEqual({ kind: 'math', html: '<span>I</span>' })
    expect(hasRowText(preview)).toBe(true)
  })
})

describe('rowFace', () => {
  // docs/133-外部メディア表示計画.md §10
  test('外部の画像・動画も顔になる。自前の添付が先、外部はその後', () => {
    // Act
    const face = rowFace(
      memoNote(`![](https://example.com/a.png)\n![](/api/images/${IMAGE})\n![](https://example.com/v.mp4)`),
      { circuitThumb: SVG, hasNotePreview: true },
    )

    // Assert
    expect(face).toEqual({
      kind: 'image',
      thumbs: [
        { name: IMAGE, isVideo: false },
        { url: 'https://example.com/a.png', media: 'image' },
        { url: 'https://example.com/v.mp4', media: 'video' },
      ],
    })
  })

  test('素の URL だけのノートは外部サムネを出さない', () => {
    expect(rowFace(memoNote('https://example.com/a.png'), { hasNotePreview: false })).toBeNull()
  })

  test('画像があれば画像を顔にする (回路図・プレビューより優先)', () => {
    // Act
    const face = rowFace(memoNote(`写真\n![](/api/images/${IMAGE})`), {
      circuitThumb: SVG,
      hasNotePreview: true,
    })

    // Assert
    expect(face).toEqual({ kind: 'image', thumbs: [{ name: IMAGE, isVideo: false }] })
  })

  test('動画は poster を出すので isVideo を立てる', () => {
    // Act
    const face = rowFace(memoNote(`![](/api/images/${VIDEO})`), { hasNotePreview: false })

    // Assert
    expect(face).toEqual({ kind: 'image', thumbs: [{ name: VIDEO, isVideo: true }] })
  })

  test('複数の画像・動画は出現順に重複なしで ROW_THUMB_MAX 枚まで並べる', () => {
    // Arrange
    const names = Array.from(
      { length: ROW_THUMB_MAX + 2 },
      (_, i) => `00000000-0000-4000-8000-00000000000${i}.jpg`,
    )
    const memo = [IMAGE, IMAGE, VIDEO, ...names].map((name) => `![](/api/images/${name})`).join('\n')

    // Act
    const face = rowFace(memoNote(memo), { hasNotePreview: false })

    // Assert
    expect(face).toEqual({
      kind: 'image',
      thumbs: [
        { name: IMAGE, isVideo: false },
        { name: VIDEO, isVideo: true },
        ...names.slice(0, ROW_THUMB_MAX - 2).map((name) => ({ name, isVideo: false })),
      ],
    })
  })

  test('画像が無ければ回路図、それも無ければノート全体プレビュー', () => {
    // Act
    const circuit = rowFace(memoNote('RC 回路'), { circuitThumb: SVG, hasNotePreview: true })
    const preview = rowFace(memoNote('文字だけ'), { hasNotePreview: true })
    const none = rowFace(memoNote('文字だけ'), { hasNotePreview: false })

    // Assert
    expect(circuit).toEqual({ kind: 'circuit', hash: SVG })
    expect(preview).toEqual({ kind: 'preview' })
    expect(none).toBeNull()
  })
})

describe('showsRowTags', () => {
  test('項目の「タグ」が入っていて、タグがあるときだけ出す', () => {
    // Act / Assert
    expect(showsRowTags({ fields: NONE }, ['bjt'])).toBe(false)
    expect(showsRowTags({ fields: fields({ tags: true }) }, ['bjt'])).toBe(true)
    expect(showsRowTags({ fields: fields({ tags: true }) }, [])).toBe(false)
  })
})

describe('rowDate', () => {
  const item = {
    createdAt: new Date('2026-01-02T00:00:00Z'),
    updatedAt: new Date('2026-03-04T00:00:00Z'),
  }

  test('項目の「日付」が切れていれば出さない', () => {
    expect(rowDate(item, { fields: NONE, dateKey: 'updatedAt' })).toBeNull()
  })

  test('並び順に合わせた列 (作成日 / 更新日) を出す', () => {
    expect(rowDate(item, { fields: fields({ date: true }), dateKey: 'createdAt' })).toBe(item.createdAt)
    expect(rowDate(item, { fields: fields({ date: true }), dateKey: 'updatedAt' })).toBe(item.updatedAt)
  })
})

describe('rowSizeOf (サムネの寸法の段)', () => {
  test('グリッドは常に大きいサムネ', () => {
    expect(rowSizeOf({ layout: 'grid', fields: NONE })).toBe('lg')
  })

  test('リストはタグか本文があれば 2 行ぶん、無ければ 1 行ぶん', () => {
    expect(rowSizeOf({ layout: 'list', fields: fields({ img: true }) })).toBe('sm')
    expect(rowSizeOf({ layout: 'list', fields: fields({ img: true, date: true }) })).toBe('sm')
    expect(rowSizeOf({ layout: 'list', fields: fields({ tags: true }) })).toBe('md')
    expect(rowSizeOf({ layout: 'list', fields: fields({ body: true }) })).toBe('md')
  })
})

describe('rowHeightRem (一度も描いていない行の見積もり)', () => {
  // 旧い 小・中・大 と同じ組は、今までの値 (実測に合わせた) のまま
  test('旧い 3 段と同じ組は今までの値', () => {
    expect(rowHeightRem({ layout: 'list', fields: fields({ img: true }) })).toBe('2.25')
    expect(rowHeightRem({ layout: 'list', fields: fields({ img: true, tags: true }) })).toBe('3.5')
    expect(rowHeightRem({ layout: 'grid', fields: fields({ img: true, tags: true, body: true }) })).toBe('7.5')
  })

  test('リストの本文は 2 行ぶん足す', () => {
    expect(rowHeightRem({ layout: 'list', fields: fields({ body: true }) })).toBe('4.5')
    expect(rowHeightRem({ layout: 'list', fields: fields({ tags: true, body: true }) })).toBe('5.75')
  })

  test('画像も本文も無いグリッドは低い', () => {
    expect(rowHeightRem({ layout: 'grid', fields: fields({ tags: true }) })).toBe('4')
    expect(rowHeightRem({ layout: 'grid', fields: NONE })).toBe('2.75')
  })

  test('画面外を飛ばすクラスは見積もりの高さを持つ', () => {
    expect(rowSkipOffscreenClass({ layout: 'list', fields: fields({ body: true }) })).toBe(
      '[content-visibility:auto] [contain-intrinsic-size:auto_4.5rem]',
    )
  })
})

describe('stretchedLinkClass / rowTintClass', () => {
  test('選択モードでは当たり判定の膜を敷かない', () => {
    // Act / Assert
    expect(stretchedLinkClass(false)).toBe('after:absolute after:inset-0')
    expect(stretchedLinkClass(true)).toBe('')
  })

  test('プレビュー中の行は hover ごと選択色に寄せる', () => {
    // Act
    const selected = rowTintClass(true)
    const plain = rowTintClass(false)

    // Assert
    expect(selected).toContain('hover:bg-[var(--row-tint-bg)]')
    expect(selected).not.toContain('bg-gray-50')
    expect(plain).toBe('hover:bg-gray-50 active:bg-gray-100')
  })
})

test('行のサムネの寸法は、近道の釦の退き先と組で決まっている', () => {
  // 変えるときは RowActions.tsx の COMPACT_PLACEMENT_CLASS (right-19 / right-23 =
  // ⋮ の 40px + サムネ + gap-3 の 12px) と CARD_PLACEMENT_CLASS (right-31 =
  // カードの余白 16px + サムネ 96px + gap-3 の 12px) も直す (docs/116 §1・
  // docs/117 §8-6)。直さないとホバーで出るゴミ箱の釦がサムネに重なる
  expect(THUMB_SIZE_CLASS.sm).toBe('size-6')
  expect(THUMB_SIZE_CLASS.md).toBe('size-10')
  expect(THUMB_SIZE_CLASS.lg).toBe('size-24')
})

describe('extraThumbClass', () => {
  test('1 枚目は常に出し、2 枚目以降は行の幅で出し入れする', () => {
    expect(extraThumbClass('sm', 0)).toBe('flex')
    expect(extraThumbClass('md', 2)).toBe('hidden @xs:flex')
    expect(extraThumbClass('sm', 3)).toBe('hidden @lg:flex')
  })

  test('カードは縦の 1 列 (2・3 枚目) を常に出し、2 列目は広いときだけ', () => {
    expect(extraThumbClass('lg', 0)).toBe('flex')
    expect(extraThumbClass('lg', 2)).toBe('flex')
    expect(extraThumbClass('lg', 4)).toBe('hidden @lg:flex')
  })
})
