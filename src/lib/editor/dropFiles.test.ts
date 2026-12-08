import { describe, expect, test } from 'vitest'
import {
  acceptsDrop,
  droppedMediaUrl,
  externalImageMarkup,
  hasDroppedFiles,
  pastedMediaUrl,
} from './dropFiles'

const ORIGIN = 'https://note.example.jp'

describe('hasDroppedFiles', () => {
  test('types に Files があれば true', () => {
    expect(hasDroppedFiles(['text/plain', 'Files'])).toBe(true)
  })

  test('文字だけのドラッグ・空・未定義は false', () => {
    expect(hasDroppedFiles(['text/plain'])).toBe(false)
    expect(hasDroppedFiles([])).toBe(false)
    expect(hasDroppedFiles(undefined)).toBe(false)
  })
})

describe('acceptsDrop', () => {
  test('ファイルと URL は受ける', () => {
    expect(acceptsDrop(['Files'])).toBe(true)
    expect(acceptsDrop(['text/uri-list', 'text/html'])).toBe(true)
  })

  test('文字だけのドラッグは受けない (本文内の移動は CodeMirror に任せる)', () => {
    expect(acceptsDrop(['text/plain'])).toBe(false)
    expect(acceptsDrop(null)).toBe(false)
  })
})

describe('droppedMediaUrl', () => {
  test('<img> の src があれば拡張子が無くても採る', () => {
    // Arrange
    const links = {
      uriList: 'https://cdn.example.com/page',
      imgSrc: 'https://cdn.example.com/photo?w=800',
    }

    // Act
    const url = droppedMediaUrl(links, ORIGIN)

    // Assert
    expect(url).toBe('https://cdn.example.com/photo?w=800')
  })

  test('<img> が無ければ画像の拡張子を持つ URL だけ採る', () => {
    expect(
      droppedMediaUrl({ uriList: 'https://example.com/a/pic.PNG', imgSrc: null }, ORIGIN),
    ).toBe('https://example.com/a/pic.PNG')
    expect(
      droppedMediaUrl({ uriList: 'https://example.com/article', imgSrc: null }, ORIGIN),
    ).toBeNull()
  })

  test('uri-list のコメント行と空行は飛ばして最初の URL を読む', () => {
    // Arrange
    const uriList = '# dragged\r\n\r\nhttps://example.com/x.jpg\r\nhttps://example.com/y.jpg'

    // Act
    const url = droppedMediaUrl({ uriList, imgSrc: null }, ORIGIN)

    // Assert
    expect(url).toBe('https://example.com/x.jpg')
  })

  test('同じオリジンの画像は採らない (本文内の添付を動かすドラッグ)', () => {
    expect(
      droppedMediaUrl(
        { uriList: `${ORIGIN}/api/images/a.webp`, imgSrc: `${ORIGIN}/api/images/a.webp` },
        ORIGIN,
      ),
    ).toBeNull()
  })

  test('data: と blob: と壊れた URL は採らない', () => {
    expect(droppedMediaUrl({ uriList: '', imgSrc: 'data:image/png;base64,AAAA' }, ORIGIN)).toBeNull()
    expect(droppedMediaUrl({ uriList: '', imgSrc: 'blob:https://x/1' }, ORIGIN)).toBeNull()
    expect(droppedMediaUrl({ uriList: 'not a url.png', imgSrc: null }, ORIGIN)).toBeNull()
    expect(droppedMediaUrl({ uriList: '', imgSrc: null }, ORIGIN)).toBeNull()
  })
})

describe('externalImageMarkup', () => {
  test('丸括弧を % にして記法を壊さない', () => {
    expect(externalImageMarkup('https://example.com/a_(1).png')).toBe(
      '![](https://example.com/a_%281%29.png)',
    )
  })
})

// docs/133-外部メディア表示計画.md §4-2
describe('droppedMediaUrl の動画・音声', () => {
  test('uri-list の動画・音声の URL も拾う', () => {
    expect(droppedMediaUrl({ uriList: 'https://example.com/v/clip.mp4', imgSrc: null }, ORIGIN)).toBe(
      'https://example.com/v/clip.mp4',
    )
    expect(droppedMediaUrl({ uriList: 'https://example.com/v/clip.webm', imgSrc: null }, ORIGIN)).toBe(
      'https://example.com/v/clip.webm',
    )
    expect(droppedMediaUrl({ uriList: 'https://example.com/a/song.mp3', imgSrc: null }, ORIGIN)).toBe(
      'https://example.com/a/song.mp3',
    )
  })
})

// docs/133-外部メディア表示計画.md §4-1
describe('pastedMediaUrl', () => {
  test('画像・動画・音声の URL 1 本だけなら、その URL を返す', () => {
    expect(pastedMediaUrl('https://example.com/a.png')).toBe('https://example.com/a.png')
    expect(pastedMediaUrl('  https://example.com/v.MP4?t=1\n')).toBe('https://example.com/v.MP4?t=1')
    expect(pastedMediaUrl('https://example.com/a.m4a')).toBe('https://example.com/a.m4a')
  })

  test('http の URL は包まない (CSP で読めず、閲覧ではリンクのまま)', () => {
    expect(pastedMediaUrl('http://example.com/a.gif')).toBeNull()
  })

  test('拡張子の無い URL・普通のページは包まない', () => {
    expect(pastedMediaUrl('https://example.com/article')).toBeNull()
    expect(pastedMediaUrl('https://cdn.example.com/photo?w=800')).toBeNull()
    expect(pastedMediaUrl('https://example.com/doc.pdf')).toBeNull()
  })

  test('文が混じる・URL が複数・URL でないものは包まない', () => {
    expect(pastedMediaUrl('見て https://example.com/a.png')).toBeNull()
    expect(pastedMediaUrl('https://example.com/a.png https://example.com/b.png')).toBeNull()
    expect(pastedMediaUrl('a.png')).toBeNull()
    expect(pastedMediaUrl('ftp://example.com/a.png')).toBeNull()
    expect(pastedMediaUrl('')).toBeNull()
  })
})
