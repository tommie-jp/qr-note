import { describe, expect, test } from 'vitest'
import { isViewerVideo, viewerMediaSrc, viewerPosterSrc } from './viewerSource'

// docs/133 §11
describe('viewerSource', () => {
  test('自前の添付は保存名から画像 API の URL を組む', () => {
    const name = '0190f3a2-7b1c-7def-8abc-0123456789ab.mp4'
    expect(isViewerVideo(name)).toBe(true)
    expect(viewerMediaSrc(name)).toContain(name)
    expect(viewerPosterSrc(name)).toContain(name)
  })

  test('自前の画像は動画ではない', () => {
    expect(isViewerVideo('0190f3a2-7b1c-7def-8abc-0123456789ab.jpg')).toBe(false)
  })

  test('外部の URL は動画として、そのまま読む。poster は無い', () => {
    const url = 'https://video.twimg.com/ext_tw_video/1/pu/vid/720x1280/a.mp4?tag=12'
    expect(isViewerVideo(url)).toBe(true)
    expect(viewerMediaSrc(url)).toBe(url)
    expect(viewerPosterSrc(url)).toBeNull()
  })
})
