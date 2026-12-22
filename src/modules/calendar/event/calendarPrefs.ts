// カレンダーの表示の設定 (docs/126 §1-12・§1-18・§1-19)。日付と予定の文字の大きさ、
// 月の左右の余白、1 日に出す予定の数、優先度ごとの色、日の一覧の並び、タグの釦。
// DB にも React にも触らない純関数で、サーバ (検査・既定) と端末 (描く) が共有する。
//
// 色 (colors・textColors)・日の一覧の並び (daySort)・タグの釦 (tags) は user_settings の 1 行
// (key = calendar-prefs、値は JSON) に保存し、端末をまたいで効く。大きさ・余白・予定数 (layout) は端末ごと (§1-20。
// 端末の localStorage が正本。iPhone と PC で別々に選べる)
import { isCalendarTagList, isCalendarTagTooLong, readCalendarTags } from './calendarTags'
import { PRIORITY_VALUES, type EventPriority } from './parseEvent'

export type DateSize = 'sm' | 'md' | 'lg'
// 月のマス目の左右の余白 (§1-19)。none 0 / sm 8px / md 16px (画面の余白と同じ)
export type SidePadding = 'none' | 'sm' | 'md'

// 日の一覧の並び (docs/126 §1-44)。manual … ︙ で並べた順 (今までの並び)、
// priority … 優先度の高い順にまとめ、境目に線を引く、tag … タグの釦の順にまとめる (§1-46)
export type DaySort = 'manual' | 'priority' | 'tag'

export const DAY_SORTS: readonly { value: DaySort; label: string }[] = [
  { value: 'manual', label: '手動' },
  { value: 'priority', label: '優先度順' },
  { value: 'tag', label: 'タグ順' },
]

// 文字色の「自動」(地の明るさから白か濃い灰を選ぶ)
export const AUTO_TEXT = 'auto'

export interface CalendarPrefs {
  dateSize: DateSize
  // マス目の予定の文字の大きさ (§1-18)。段階は日付と同じ小・中・大
  eventSize: DateSize
  sidePadding: SidePadding
  // 1 マスに出す行 (祝日名 + 予定) の数 (§1-19)。マスの高さはこの行数で固定する
  eventsPerDay: number
  // 地の色。#rrggbb (小文字)
  colors: Record<EventPriority, string>
  // 文字の色。#rrggbb (小文字) か 'auto'
  textColors: Record<EventPriority, string>
  daySort: DaySort
  // 月の見出し行に釦で並べるタグ (正規化済み、並びは釦の順。docs/139 段 2)
  tags: readonly string[]
}

// 端末ごとの表示の項目 (§1-20)
export type CalendarLayout = Pick<CalendarPrefs, 'dateSize' | 'eventSize' | 'sidePadding' | 'eventsPerDay'>

export const CALENDAR_PREFS_SETTING_KEY = 'calendar-prefs'

export const SIDE_PADDINGS: readonly { value: SidePadding; label: string }[] = [
  { value: 'none', label: '0' },
  { value: 'sm', label: '小' },
  { value: 'md', label: '中' },
]

export const MIN_EVENTS_PER_DAY = 3
export const MAX_EVENTS_PER_DAY = 20

export const DATE_SIZES: readonly { value: DateSize; label: string }[] = [
  { value: 'sm', label: '小' },
  { value: 'md', label: '中' },
  { value: 'lg', label: '大' },
]

// 既定は §1-11 の色 (Tailwind の red/orange/green-200)。5 段にしたとき足した最高は
// red-400、最低は blue-200
export const DEFAULT_CALENDAR_PREFS: CalendarPrefs = {
  dateSize: 'md',
  eventSize: 'md',
  sidePadding: 'md',
  eventsPerDay: 5,
  colors: { highest: '#f87171', high: '#fecaca', normal: '#fed7aa', low: '#bbf7d0', lowest: '#bfdbfe' },
  textColors: { highest: AUTO_TEXT, high: AUTO_TEXT, normal: AUTO_TEXT, low: AUTO_TEXT, lowest: AUTO_TEXT },
  daySort: 'manual',
  tags: [],
}

// 文字色のテンプレート (濃い灰・白・濃い赤・濃い橙・濃い緑・濃い青・灰)
export const TEXT_TEMPLATE_COLORS: readonly string[] = [
  '#1f2937',
  '#ffffff',
  '#b91c1c',
  '#c2410c',
  '#15803d',
  '#1d4ed8',
  '#6b7280',
]

// メニューに並べるテンプレート色 (白 + 薄い 9 色 + SaiSuke2 風の濃い 5 色)
export const TEMPLATE_COLORS: readonly string[] = [
  '#ffffff',
  '#fecaca',
  '#fed7aa',
  '#fef08a',
  '#bbf7d0',
  '#99f6e4',
  '#bfdbfe',
  '#e9d5ff',
  '#fbcfe8',
  '#e5e7eb',
  '#f43f5e',
  '#f97316',
  '#22c55e',
  '#3b82f6',
  '#6b7280',
]

const HEX = /^#[0-9a-f]{6}$/i

const isDateSize = (value: unknown): value is DateSize => DATE_SIZES.some((size) => size.value === value)
const isSidePadding = (value: unknown): value is SidePadding => SIDE_PADDINGS.some((p) => p.value === value)
const isEventsPerDay = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= MIN_EVENTS_PER_DAY && value <= MAX_EVENTS_PER_DAY
const isHex = (value: unknown): value is string => typeof value === 'string' && HEX.test(value)

const isTextColor = (value: unknown): value is string => value === AUTO_TEXT || isHex(value)
const isDaySort = (value: unknown): value is DaySort => DAY_SORTS.some((s) => s.value === value)

// 5 段にする前 (3 段) から居た優先度。この 3 つは色の表に必ず要る
const REQUIRED_PRIORITIES: readonly EventPriority[] = ['high', 'normal', 'low']

// 送られてきた設定の形 (どの項目も未検査)
interface RawPrefs {
  dateSize?: unknown
  eventSize?: unknown
  sidePadding?: unknown
  eventsPerDay?: unknown
  colors?: unknown
  textColors?: unknown
  daySort?: unknown
  tags?: unknown
}

// layout の項目を確かめ、省略は既定で埋める。知らない値があれば null
function validateLayout({ dateSize, eventSize, sidePadding, eventsPerDay }: RawPrefs): CalendarLayout | null {
  if (
    (dateSize !== undefined && !isDateSize(dateSize)) ||
    (eventSize !== undefined && !isDateSize(eventSize)) ||
    (sidePadding !== undefined && !isSidePadding(sidePadding)) ||
    (eventsPerDay !== undefined && !isEventsPerDay(eventsPerDay))
  ) {
    return null
  }
  return {
    dateSize: dateSize ?? DEFAULT_CALENDAR_PREFS.dateSize,
    eventSize: eventSize ?? DEFAULT_CALENDAR_PREFS.eventSize,
    sidePadding: sidePadding ?? DEFAULT_CALENDAR_PREFS.sidePadding,
    eventsPerDay: eventsPerDay ?? DEFAULT_CALENDAR_PREFS.eventsPerDay,
  }
}

// 優先度ごとの色の表を確かめて小文字にそろえる。表でない・知らない値があれば null。
// 最高・最低は省いてよい (3 段の頃の画面が送ってくる) — 省いたら既定で埋める
function validatePriorityColors(
  value: unknown,
  ok: (value: unknown) => value is string,
  fallback: Record<EventPriority, string>,
): Record<EventPriority, string> | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const record = value as Record<string, unknown>
  const valid = PRIORITY_VALUES.every((p) =>
    REQUIRED_PRIORITIES.includes(p) ? ok(record[p]) : record[p] === undefined || ok(record[p]),
  )
  if (!valid) {
    return null
  }
  return Object.fromEntries(
    PRIORITY_VALUES.map((p) => [p, record[p] === undefined ? fallback[p] : String(record[p]).toLowerCase()]),
  ) as Record<EventPriority, string>
}

// 色のほかのサーバに置く項目 (並び・タグの釦)。省けば base のまま、知らない値は null
function validateSynced({ daySort, tags }: RawPrefs, base: CalendarPrefs): Pick<CalendarPrefs, 'daySort' | 'tags'> | null {
  if ((daySort !== undefined && !isDaySort(daySort)) || (tags !== undefined && !isCalendarTagList(tags))) {
    return null
  }
  // 長すぎるタグは新しく足す分だけ断る (前から有る長いタグで、ほかの設定の保存まで失敗させない)
  if (tags?.some((tag) => isCalendarTagTooLong(tag) && !base.tags.includes(tag))) {
    return null
  }
  return { daySort: daySort ?? base.daySort, tags: tags ?? base.tags }
}

// API の入口。知らない値は畳まず断る (送り手が保存できたと思い込まないように)。
// 色 (colors) のほかは省略してよい。いまの画面は色と並びを送る (layout は端末ごと。§1-20)。
// 前の版の画面は全体を送ってくるので、来た値は検査する (保存しても読む側は使わない)。
// 省いた項目 (並び・タグ・最高と最低の色) は base (保存済みの値) のまま — 3 段の頃の画面が
// 色を保存しても、最高・最低の色と並びは戻らない
export function validateCalendarPrefs(value: unknown, base: CalendarPrefs = DEFAULT_CALENDAR_PREFS): CalendarPrefs | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const raw = value as RawPrefs
  if (typeof raw.colors !== 'object' || raw.colors === null) {
    return null
  }
  const layout = validateLayout(raw)
  const colors = validatePriorityColors(raw.colors, isHex, base.colors)
  const synced = validateSynced(raw, base)
  if (layout === null || colors === null || synced === null) {
    return null
  }
  if (raw.textColors === undefined) {
    return { ...layout, colors, textColors: base.textColors, ...synced }
  }
  const textColors = validatePriorityColors(raw.textColors, isTextColor, base.textColors)
  return textColors === null ? null : { ...layout, colors, textColors, ...synced }
}

// 保存値 (JSON 文字列) を畳む。読めない所は既定に寄せる (表示の設定なので
// 壊れていても既定で描けば困らない)
export function parseCalendarPrefs(raw: string | null): CalendarPrefs {
  let value: unknown = null
  try {
    value = raw === null ? null : JSON.parse(raw)
  } catch {
    return DEFAULT_CALENDAR_PREFS
  }
  const v = (typeof value === 'object' && value !== null ? value : {}) as RawPrefs
  const record = (x: unknown) => (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>
  const c = record(v.colors)
  const t = record(v.textColors)
  const pick = (from: Record<string, unknown>, ok: (x: unknown) => x is string, fallback: Record<EventPriority, string>) =>
    Object.fromEntries(PRIORITY_VALUES.map((p) => [p, ok(from[p]) ? String(from[p]).toLowerCase() : fallback[p]])) as Record<
      EventPriority,
      string
    >
  return {
    dateSize: isDateSize(v.dateSize) ? v.dateSize : DEFAULT_CALENDAR_PREFS.dateSize,
    eventSize: isDateSize(v.eventSize) ? v.eventSize : DEFAULT_CALENDAR_PREFS.eventSize,
    sidePadding: isSidePadding(v.sidePadding) ? v.sidePadding : DEFAULT_CALENDAR_PREFS.sidePadding,
    eventsPerDay: isEventsPerDay(v.eventsPerDay) ? v.eventsPerDay : DEFAULT_CALENDAR_PREFS.eventsPerDay,
    colors: pick(c, isHex, DEFAULT_CALENDAR_PREFS.colors),
    textColors: pick(t, isTextColor, DEFAULT_CALENDAR_PREFS.textColors),
    daySort: isDaySort(v.daySort) ? v.daySort : DEFAULT_CALENDAR_PREFS.daySort,
    tags: readCalendarTags(v.tags),
  }
}

export function layoutOf(prefs: CalendarPrefs): CalendarLayout {
  const { dateSize, eventSize, sidePadding, eventsPerDay } = prefs
  return { dateSize, eventSize, sidePadding, eventsPerDay }
}

// 端末の写し (JSON) から layout だけを読む。前の版の写し (色も含む全体) もそのまま読める
export function parseCalendarLayout(raw: string | null): CalendarLayout {
  return layoutOf(parseCalendarPrefs(raw))
}

// 地の色に載せる文字の色。WCAG の相対輝度で、明るい地は濃い灰、暗い地は白
export function readableTextColor(hex: string): string {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
  // 白との対比と濃い灰 (#1f2937、輝度 ≒ 0.019) との対比の大きいほう
  return (1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.069 ? '#ffffff' : '#1f2937')
}

// 優先度の帯の文字の色。自動なら地の明るさから選ぶ
export function eventTextColor(prefs: CalendarPrefs, priority: EventPriority): string {
  const chosen = prefs.textColors[priority]
  return chosen === AUTO_TEXT ? readableTextColor(prefs.colors[priority]) : chosen
}
