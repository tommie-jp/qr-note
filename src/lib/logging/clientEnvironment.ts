// /logs に出す「この端末の環境」(PWA か・OS・ブラウザ・画面など)。
//
// ログを貼って調べるとき、「どの端末のどの起動のしかたで起きたか」が毎回要る。
// iPhone の PWA とタブ、Windows の Chrome では壊れ方が違う (タッチ・表示モード・
// Service Worker・32bit ブラウザ) ので、ログと一緒にコピーできるようにする。
//
// 読む所 (collectEnvironmentSource) と文字にする所 (describeEnvironment) を分ける。
// 後者は純粋な関数で、UA の読み分けをテストで押さえる。

import { isStandaloneDisplay } from '@/lib/offline/displayMode'
import { deviceLabel } from './clientPayload'
import { readEnvInfo, type EnvInfo } from './diagLog'

// ブラウザから読んだ生の値。null は「取れない」(不明) の意
export interface EnvironmentSource {
  userAgent: string
  // iPadOS は既定で Mac の UA を名乗る。タッチ点の数でしか見分けられない
  maxTouchPoints: number
  isStandalone: boolean
  viewportWidth: number
  viewportHeight: number
  screenWidth: number
  screenHeight: number
  devicePixelRatio: number
  language: string
  timeZone: string | null
  isOnline: boolean
  // Network Information API (Chromium 系だけ)
  effectiveType: string | null
  // このページを Service Worker が握っているか。対応していなければ null
  hasServiceWorkerController: boolean | null
  // User-Agent Client Hints の platformVersion (Chromium 系だけ)。
  // Windows 10 と 11 は UA では区別できず (どちらも NT 10.0)、これでしか分からない
  platformVersion: string | null
  envInfo: EnvInfo
}

export interface EnvironmentRow {
  label: string
  value: string
}

// Windows 11 は platformVersion の先頭が 13 以上 (Microsoft の案内どおり)
const WINDOWS_11_MIN_PLATFORM_MAJOR = 13

function windowsName(platformVersion: string | null): string {
  if (platformVersion === null) {
    return 'Windows'
  }
  const major = Number.parseInt(platformVersion.split('.')[0] ?? '', 10)
  if (Number.isNaN(major)) {
    return 'Windows'
  }
  if (major >= WINDOWS_11_MIN_PLATFORM_MAJOR) {
    return 'Windows 11'
  }
  return major > 0 ? 'Windows 10' : 'Windows (8.1 以前)'
}

// OS の名前と、分かるなら版。UA の版が凍っている OS (macOS は 10_15_7 固定) は
// 版を出さない — 嘘の数字を貼らせるより、無いほうが調査を誤らせない
export function osName(source: Pick<EnvironmentSource, 'userAgent' | 'maxTouchPoints' | 'platformVersion'>): string {
  const ua = source.userAgent
  const ios = /(iPhone|iPad|iPod).*? OS (\d+)[_.](\d+)/.exec(ua)
  if (ios) {
    return `${ios[1] === 'iPad' ? 'iPadOS' : 'iOS'} ${ios[2]}.${ios[3]}`
  }
  if (/Macintosh/.test(ua)) {
    // Mac にタッチ画面は無い。タッチ点があれば PC 表示の iPad
    return source.maxTouchPoints > 1 ? 'iPadOS (PC 向け表示)' : 'macOS'
  }
  const android = /Android (\d+(?:\.\d+)?)/.exec(ua)
  if (android) {
    return `Android ${android[1]}`
  }
  if (/Windows/.test(ua)) {
    return windowsName(source.platformVersion)
  }
  if (/CrOS/.test(ua)) {
    return 'ChromeOS'
  }
  if (/Linux/.test(ua)) {
    return 'Linux'
  }
  return '不明'
}

// 並びに意味がある: Edge も Chrome も UA に "Chrome/" と "Safari/" を持つので、
// 名乗りの狭いものから先に見る。iOS の各社ブラウザ (CriOS など) は中身が
// WebKit なので、そう書き添える (Chrome の不具合として調べないように)
const BROWSER_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/EdgiOS\/(\d+)/, 'Edge (iOS・WebKit)'],
  [/CriOS\/(\d+)/, 'Chrome (iOS・WebKit)'],
  [/FxiOS\/(\d+)/, 'Firefox (iOS・WebKit)'],
  [/Edg(?:A)?\/(\d+)/, 'Edge'],
  [/OPR\/(\d+)/, 'Opera'],
  [/Firefox\/(\d+)/, 'Firefox'],
  [/Chrome\/(\d+)/, 'Chrome'],
  [/Version\/(\d+(?:\.\d+)?).*Safari\//, 'Safari'],
]

export function browserName(userAgent: string): string {
  for (const [pattern, name] of BROWSER_PATTERNS) {
    const match = pattern.exec(userAgent)
    if (match) {
      return `${name} ${match[1]}`
    }
  }
  // iOS の PWA (standalone) は Version/ も Safari/ も付けない
  if (/AppleWebKit/.test(userAgent) && /(iPhone|iPad|iPod)/.test(userAgent)) {
    return 'Safari (WebKit)'
  }
  return '不明'
}

function launchMode(isStandalone: boolean): string {
  return isStandalone ? 'PWA (ホーム画面から起動)' : 'ブラウザのタブ'
}

function hardwareText(info: EnvInfo): string | null {
  const parts: string[] = []
  if (info.bitness) {
    parts.push(
      `ブラウザ ${info.bitness}bit${info.architecture ? ` ${info.architecture}` : ''}${
        info.wow64 ? ' (WOW64)' : ''
      }`,
    )
  }
  if (info.deviceMemoryGB !== null) {
    parts.push(`RAM ~${info.deviceMemoryGB}GB`)
  }
  if (info.cores !== null) {
    parts.push(`CPUコア ${info.cores}`)
  }
  return parts.length > 0 ? parts.join(' / ') : null
}

// 1 行の要約 (畳んだときの見出し)。「iPhone の PWA か」が一目で分かればよい
export function environmentSummary(source: EnvironmentSource): string {
  return [
    deviceLabel(source.userAgent),
    osName(source),
    browserName(source.userAgent),
    launchMode(source.isStandalone),
  ].join(' / ')
}

// 画面とコピーの両方に出す行。source が null (読む前・SSR) のときは版だけ
export function describeEnvironment(
  source: EnvironmentSource | null,
  appVersion: string,
): EnvironmentRow[] {
  const rows: EnvironmentRow[] = [{ label: 'アプリ版', value: appVersion }]
  if (source === null) {
    return rows
  }
  rows.push(
    { label: '起動', value: launchMode(source.isStandalone) },
    { label: '端末', value: deviceLabel(source.userAgent) },
    { label: 'OS', value: osName(source) },
    { label: 'ブラウザ', value: browserName(source.userAgent) },
    {
      label: '画面',
      value: `表示域 ${source.viewportWidth}×${source.viewportHeight} / 画面 ${source.screenWidth}×${source.screenHeight} (CSS px) / 倍率 ${source.devicePixelRatio}`,
    },
    {
      label: 'タッチ',
      value: source.maxTouchPoints > 0 ? `あり (${source.maxTouchPoints} 点)` : 'なし',
    },
  )
  const hardware = hardwareText(source.envInfo)
  if (hardware !== null) {
    rows.push({ label: '性能', value: hardware })
  }
  rows.push({
    label: '回線',
    value: `${source.isOnline ? 'オンライン' : 'オフライン'}${
      source.effectiveType ? ` (${source.effectiveType})` : ''
    }`,
  })
  if (source.hasServiceWorkerController !== null) {
    rows.push({
      label: 'Service Worker',
      value: source.hasServiceWorkerController ? '有効 (このページを制御中)' : 'なし',
    })
  }
  rows.push(
    {
      label: '言語・時間帯',
      value: `${source.language}${source.timeZone ? ` / ${source.timeZone}` : ''}`,
    },
    { label: 'User-Agent', value: source.userAgent },
  )
  return rows
}

// 貼り先でログの前に置く塊。ログ本文と見分けが付くよう見出しを付ける
export function formatEnvironmentForCopy(rows: readonly EnvironmentRow[]): string {
  return ['[環境] ログを表示した端末', ...rows.map((row) => `${row.label}: ${row.value}`)].join(
    '\n',
  )
}

// 環境 + ログを 1 つの貼り付け用テキストにする。ログが空でも環境は渡す
export function joinEnvironmentAndLogs(environmentText: string, logsText: string): string {
  return logsText === '' ? environmentText : `${environmentText}\n\n${logsText}`
}

async function readPlatformVersion(nav: Navigator): Promise<string | null> {
  const data = (
    nav as Navigator & {
      userAgentData?: {
        getHighEntropyValues?: (hints: string[]) => Promise<Record<string, unknown>>
      }
    }
  ).userAgentData
  if (typeof data?.getHighEntropyValues !== 'function') {
    return null
  }
  try {
    const hints = await data.getHighEntropyValues(['platformVersion'])
    return typeof hints.platformVersion === 'string' ? hints.platformVersion : null
  } catch {
    // 拒否・非対応は「不明」のまま (diagLog.readEnvInfo と同じ扱い)
    return null
  }
}

function readTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null
  } catch {
    return null
  }
}

// ブラウザから環境を読む。マウント後にだけ呼ぶこと (window が要る)
export async function collectEnvironmentSource(): Promise<EnvironmentSource> {
  const nav = window.navigator
  const connection = (nav as Navigator & { connection?: { effectiveType?: unknown } }).connection
  const [platformVersion, envInfo] = await Promise.all([readPlatformVersion(nav), readEnvInfo(nav)])
  return {
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    isStandalone: isStandaloneDisplay(),
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    devicePixelRatio: window.devicePixelRatio,
    language: nav.language,
    timeZone: readTimeZone(),
    isOnline: nav.onLine,
    effectiveType: typeof connection?.effectiveType === 'string' ? connection.effectiveType : null,
    hasServiceWorkerController:
      'serviceWorker' in nav ? nav.serviceWorker.controller !== null : null,
    platformVersion,
    envInfo,
  }
}
