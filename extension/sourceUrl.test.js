import { describe, expect, test } from 'vitest'
import {
  clipSourceUrl,
  fetchableMediaUrl,
  originalImageUrl,
  videoPostable,
  xVideoTarget,
} from './sourceUrl.js'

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

describe('fetchableMediaUrl (取りに行ってよい画像・動画の URL か)', () => {
  test('http / https だけ', () => {
    expect(fetchableMediaUrl('https://a.example/x.jpg')).toBe(true)
    expect(fetchableMediaUrl('http://a.example/x.jpg')).toBe(true)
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
      expect(fetchableMediaUrl(url), String(url)).toBe(false)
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

describe('xVideoTarget (投稿する X の動画)', () => {
  test('content script が控えた投稿と番号から、投稿の URL と /video/n を作る', () => {
    expect(
      xVideoTarget({ postUrl: 'https://x.com/Ayu_Saeki/status/2131222580606464439', index: 2 }, 'https://x.com/home'),
    ).toEqual({
      postUrl: 'https://x.com/Ayu_Saeki/status/2131222580606464439',
      videoUrl: 'https://x.com/Ayu_Saeki/status/2131222580606464439/video/2',
    })
  })

  test('控えが無ければページの URL (投稿の画面) から取り、1 本目にする', () => {
    expect(xVideoTarget(null, 'https://x.com/a/status/9/video/1')).toEqual({
      postUrl: 'https://x.com/a/status/9',
      videoUrl: 'https://x.com/a/status/9/video/1',
    })
  })

  test('番号が変 (0・小数・5 以上・文字) なら 1 本目', () => {
    for (const index of [0, 1.5, 5, '2', undefined]) {
      expect(xVideoTarget({ postUrl: 'https://x.com/a/status/9', index }, '')?.videoUrl, String(index)).toBe(
        'https://x.com/a/status/9/video/1',
      )
    }
  })

  test('X の投稿でなければ null', () => {
    expect(xVideoTarget(null, 'https://x.com/home')).toBeNull()
    expect(xVideoTarget({ postUrl: 'https://example.com/a', index: 1 }, 'https://example.com/')).toBeNull()
  })
})

describe('videoPostable (右クリックした動画を投稿できるか)', () => {
  const POST = 'https://x.com/someone/status/1234567890'

  test('動画の上でなければ true (項目は出したままにする)', () => {
    expect(videoPostable(null, 'https://example.com/')).toBe(true)
    expect(videoPostable(undefined, 'https://example.com/')).toBe(true)
  })

  test('src が https の動画は投稿できる', () => {
    const video = { src: 'https://example.com/a.mp4', live: false, postUrl: null }
    expect(videoPostable(video, 'https://example.com/')).toBe(true)
  })

  test('blob: の動画は X の投稿でなければ投稿できない', () => {
    const video = { src: 'blob:https://www.youtube.com/abc', live: false, postUrl: null }
    expect(videoPostable(video, 'https://www.youtube.com/watch?v=abc')).toBe(false)
  })

  test('blob: でも X の投稿を突き止められれば投稿できる', () => {
    const video = { src: 'blob:https://x.com/abc', live: false, postUrl: POST }
    expect(videoPostable(video, 'https://x.com/home')).toBe(true)
  })

  test('blob: でもページが X の投稿の画面なら投稿できる', () => {
    const video = { src: 'blob:https://x.com/abc', live: false, postUrl: null }
    expect(videoPostable(video, `${POST}/video/1`)).toBe(true)
  })

  test('X のライブ配信の画面 (投稿の形でない URL) の動画は投稿できない', () => {
    const video = { src: 'blob:https://x.com/abc', live: false, postUrl: null }
    expect(videoPostable(video, 'https://x.com/i/broadcasts/1abcDEF')).toBe(false)
  })

  test('ライブ配信 (終わりが無い) は投稿の中でも src が https でも投稿できない', () => {
    expect(videoPostable({ src: 'blob:https://x.com/abc', live: true, postUrl: POST }, POST)).toBe(
      false,
    )
    expect(
      videoPostable({ src: 'https://example.com/live.mp4', live: true, postUrl: null }, POST),
    ).toBe(false)
  })
})
