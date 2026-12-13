import { expect, test } from 'vitest'
import {
  browserName,
  describeEnvironment,
  environmentSummary,
  formatEnvironmentForCopy,
  joinEnvironmentAndLogs,
  osName,
  type EnvironmentSource,
} from './clientEnvironment'

// 実機から採った形の UA。読み分けを間違えると、貼られたログを別の端末の
// 不具合として調べることになる

const UA_IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
// iOS の PWA (standalone) は Version/ も Safari/ も付けない
const UA_IPHONE_PWA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
const UA_IPHONE_CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.7339.101 Mobile/15E148 Safari/604.1'
const UA_WINDOWS_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const UA_WINDOWS_EDGE = `${UA_WINDOWS_CHROME} Edg/140.0.0.0`
const UA_WINDOWS_FIREFOX =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0'
const UA_MAC_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'
const UA_ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'

function sourceOf(overrides: Partial<EnvironmentSource> = {}): EnvironmentSource {
  return {
    userAgent: UA_IPHONE_PWA,
    maxTouchPoints: 5,
    isStandalone: true,
    viewportWidth: 393,
    viewportHeight: 852,
    screenWidth: 393,
    screenHeight: 852,
    devicePixelRatio: 3,
    language: 'ja-JP',
    timeZone: 'Asia/Tokyo',
    isOnline: true,
    effectiveType: null,
    hasServiceWorkerController: true,
    platformVersion: null,
    envInfo: {
      bitness: null,
      architecture: null,
      wow64: null,
      deviceMemoryGB: null,
      cores: null,
    },
    ...overrides,
  }
}

const os = (userAgent: string, maxTouchPoints = 0, platformVersion: string | null = null) =>
  osName({ userAgent, maxTouchPoints, platformVersion })

test('iPhone は iOS の版まで読む', () => {
  expect(os(UA_IPHONE_SAFARI, 5)).toBe('iOS 18.5')
})

test('Mac を名乗っていてもタッチ点があれば iPad と読む', () => {
  expect(os(UA_MAC_SAFARI, 5)).toBe('iPadOS (PC 向け表示)')
  expect(os(UA_MAC_SAFARI, 0)).toBe('macOS')
})

test('Windows 10 と 11 は platformVersion で分ける', () => {
  expect(os(UA_WINDOWS_CHROME, 0, '19.0.0')).toBe('Windows 11')
  expect(os(UA_WINDOWS_CHROME, 0, '10.0.0')).toBe('Windows 10')
})

test('platformVersion が取れない Windows は版を言い切らない', () => {
  expect(os(UA_WINDOWS_FIREFOX)).toBe('Windows')
})

test('Android は Linux より先に読む', () => {
  expect(os(UA_ANDROID_CHROME, 5)).toBe('Android 15')
})

test('Edge は Chrome と読み違えない', () => {
  expect(browserName(UA_WINDOWS_EDGE)).toBe('Edge 140')
  expect(browserName(UA_WINDOWS_CHROME)).toBe('Chrome 140')
  expect(browserName(UA_WINDOWS_FIREFOX)).toBe('Firefox 143')
})

test('iOS の Chrome は中身が WebKit だと書き添える', () => {
  expect(browserName(UA_IPHONE_CHROME)).toBe('Chrome (iOS・WebKit) 140')
})

test('Safari は版まで読み、iOS の PWA は版なしでも Safari と読む', () => {
  expect(browserName(UA_IPHONE_SAFARI)).toBe('Safari 18.5')
  expect(browserName(UA_IPHONE_PWA)).toBe('Safari (WebKit)')
})

test('要約は端末・OS・ブラウザ・起動のしかたを 1 行にする', () => {
  expect(environmentSummary(sourceOf())).toBe(
    'iPhone / iOS 18.5 / Safari (WebKit) / PWA (ホーム画面から起動)',
  )
  expect(
    environmentSummary(
      sourceOf({
        userAgent: UA_WINDOWS_CHROME,
        maxTouchPoints: 0,
        isStandalone: false,
        platformVersion: '19.0.0',
      }),
    ),
  ).toBe('PC / Windows 11 / Chrome 140 / ブラウザのタブ')
})

test('読む前 (SSR) はアプリ版だけを出す', () => {
  expect(describeEnvironment(null, '0.23.180')).toEqual([
    { label: 'アプリ版', value: '0.23.180' },
  ])
})

test('取れない項目の行は出さない', () => {
  const labels = describeEnvironment(
    sourceOf({ hasServiceWorkerController: null }),
    '0.23.180',
  ).map((row) => row.label)

  expect(labels).not.toContain('性能')
  expect(labels).not.toContain('Service Worker')
  expect(labels).toContain('User-Agent')
})

test('性能は取れた分だけ並べる', () => {
  const rows = describeEnvironment(
    sourceOf({
      envInfo: {
        bitness: '64',
        architecture: 'x86',
        wow64: false,
        deviceMemoryGB: 8,
        cores: 16,
      },
    }),
    '0.23.180',
  )

  expect(rows.find((row) => row.label === '性能')?.value).toBe(
    'ブラウザ 64bit x86 / RAM ~8GB / CPUコア 16',
  )
})

test('コピーは見出しと「名前: 値」の行にする', () => {
  const text = formatEnvironmentForCopy(describeEnvironment(sourceOf(), '0.23.180'))

  expect(text.split('\n').slice(0, 3)).toEqual([
    '[環境] ログを表示した端末',
    'アプリ版: 0.23.180',
    '起動: PWA (ホーム画面から起動)',
  ])
  expect(text).toContain('画面: 表示域 393×852 / 画面 393×852 (CSS px) / 倍率 3')
  expect(text).toContain(`User-Agent: ${UA_IPHONE_PWA}`)
})

test('ログが空でも環境だけは渡す', () => {
  expect(joinEnvironmentAndLogs('[環境]', '')).toBe('[環境]')
  expect(joinEnvironmentAndLogs('[環境]', '[error] サーバ')).toBe('[環境]\n\n[error] サーバ')
})
