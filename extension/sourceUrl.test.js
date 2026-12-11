import { describe, expect, test } from 'vitest'
import { clipSourceUrl, fetchableImageUrl, originalImageUrl } from './sourceUrl.js'

const MEDIA = 'https://pbs.twimg.com/media/BhxWutnCEAAtEQ6'

describe('originalImageUrl (X の画像を原寸に直す)', () => {
  test('name=small などは name=orig に書き換える', () => {
    expect(originalImageUrl(`${MEDIA}?format=jpg&name=small`)).toBe(
      `${MEDIA}?format=jpg&name=orig`,
    )
    expect(originalImageUrl(`${MEDIA}?format=webp&name=900x900`)).toBe(
      `${MEDIA}?format=webp&name=orig`,
    )
  })

  test('name が無ければ name=orig を足す', () => {
    expect(originalImageUrl(`${MEDIA}?format=png`)).toBe(`${MEDIA}?format=png&name=orig`)
  })

  test('古い形 (.jpg:large・.jpg) は :orig にする', () => {
    expect(originalImageUrl(`${MEDIA}.jpg:large`)).toBe(`${MEDIA}.jpg:orig`)
    expect(originalImageUrl(`${MEDIA}.png`)).toBe(`${MEDIA}.png:orig`)
  })

  test('pbs.twimg.com/media/ 以外はそのまま', () => {
    const others = [
      'https://pbs.twimg.com/profile_images/1/a_normal.jpg?name=small',
      'https://example.com/media/a.jpg?name=small',
      'https://pbs.twimg.com.evil.example/media/a?name=small',
    ]
    for (const url of others) {
      expect(originalImageUrl(url)).toBe(url)
    }
  })

  test('URL として読めなければそのまま', () => {
    expect(originalImageUrl('not a url')).toBe('not a url')
  })
})

describe('fetchableImageUrl (取りに行ってよい画像の URL か)', () => {
  test('http / https だけ', () => {
    expect(fetchableImageUrl('https://a.example/x.jpg')).toBe(true)
    expect(fetchableImageUrl('http://a.example/x.jpg')).toBe(true)
  })

  test('data: blob: file: chrome: などは取らない', () => {
    for (const url of [
      'data:image/png;base64,AAAA',
      'blob:https://x.com/1234',
      'file:///etc/passwd',
      'chrome://settings',
      'not a url',
      undefined,
    ]) {
      expect(fetchableImageUrl(url), String(url)).toBe(false)
    }
  })
})

describe('clipSourceUrl (出典の URL)', () => {
  test('画像を包むリンクが投稿 (/photo/n) なら、投稿の URL にする', () => {
    expect(
      clipSourceUrl({
        linkUrl: 'https://x.com/NASA/status/1234567890/photo/2',
        pageUrl: 'https://x.com/home',
      }),
    ).toBe('https://x.com/NASA/status/1234567890')
  })

  test('twitter.com・mobile.・www. の投稿も x.com に揃える', () => {
    for (const linkUrl of [
      'https://twitter.com/a_b/status/1',
      'https://mobile.twitter.com/a_b/status/1/photo/1',
      'https://www.x.com/a_b/status/1?s=20',
    ]) {
      expect(clipSourceUrl({ linkUrl, pageUrl: 'https://x.com/home' }), linkUrl).toBe(
        'https://x.com/a_b/status/1',
      )
    }
  })

  test('リンクが無い (画像を開いた画面) ときはページの URL から投稿を取る', () => {
    expect(
      clipSourceUrl({ pageUrl: 'https://x.com/user/status/99/photo/1' }),
    ).toBe('https://x.com/user/status/99')
  })

  test('投稿でなければページの URL', () => {
    expect(
      clipSourceUrl({
        linkUrl: 'https://example.com/article',
        pageUrl: 'https://example.com/gallery?id=1',
      }),
    ).toBe('https://example.com/gallery?id=1')
  })

  test('ページの URL も無ければ null', () => {
    expect(clipSourceUrl({})).toBeNull()
  })
})
