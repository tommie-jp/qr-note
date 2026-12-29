// QR ノートの予定を Claude から読み書きするツール (docs/138-MCP対応計画.md §4-3)。
// DB は CalendarRepo (repo.ts) 越しにしか触らない — テストでは差し替える。
//
// 守っていること:
//   - 時刻はすべて JST。日付は YYYY-MM-DD、時刻は HH:MM (24 時間)
//   - 触れるのは #予定 の付いた、ゴミ箱に無い、日時の読めるノートだけ
//     (itemId を当てて普通のノートを書き換える・消すことはできない)
//   - 書き換えは本文の決まった所だけ (event/eventMemo.ts の作法)。ほかの行は残す
//   - 消すのはゴミ箱へ移すだけ。QR ノートのゴミ箱から戻せる
//   - 繰り返しの予定は作らない (QR ノートがまだ持っていない。docs/126)
import { MAX_QUERY_LENGTH } from '@/lib/api/searchParams'
import { extractProps } from '@/lib/markdown/props'
import {
  optionalBoolean,
  optionalInteger,
  optionalString,
  rejectUnknownKeys,
  requiredItemId,
  requiredString,
} from '@/lib/mcp/args'
import { assertWritableText, redactSecrets } from '@/lib/mcp/notes/noteText'
import { assertSafeBody } from '@/lib/mcp/notes/writeGuard'
import { ToolError, type McpTool } from '@/lib/mcp/types'
import { MAX_TEXT_LENGTH } from '@/lib/validation'
import type { CalendarPayload, EventDto } from '../api/calendarDto'
import {
  eventTitleOf,
  moveEventDate,
  newEventMemo,
  setEventCancelled,
  setEventDone,
  setEventPriority,
  setEventTime,
  setEventTitle,
} from '../event/eventMemo'
import { EVENT_TAG, eventOnlyQuery } from '../event/eventScope'
import { addDays, jstDate, jstParts } from '../event/eventTime'
import { isClosed } from '../event/monthLayout'
import {
  eventPriority,
  PRIORITY_VALUES,
  isEventCancelled,
  isEventDone,
  parseEvent,
  type EventFields,
  type EventPriority,
} from '../event/parseEvent'
import {
  optionalClockMinutes,
  optionalDate,
  optionalPriority,
  optionalTime,
  requiredDate,
} from './args'
import { findFreeSlots } from './freeTime'

export interface EventNote {
  itemId: string
  memo: string
  tags: readonly string[]
  updatedAt: Date
  deleted: boolean
}

export type UpdateResult = 'ok' | 'conflict' | 'missing' | 'historyFailed'

export interface CalendarRepo {
  // [from, to) に掛かる予定。query は検索式 (#予定 を含めて渡す)
  listEvents(query: string, from: Date, to: Date): Promise<CalendarPayload>
  getNote(itemId: string): Promise<EventNote | null>
  // 新しいノートを作り、その itemId を返す
  createNote(memo: string): Promise<string>
  // いまの本文を履歴に残してから、updatedAt が読んだときのままなら書く
  updateNote(itemId: string, memo: string, updatedAt: Date): Promise<UpdateResult>
  // ゴミ箱へ移す
  trashNote(itemId: string): Promise<void>
}

export interface CalendarToolContext {
  readonly repo: CalendarRepo
  readonly now: () => Date
  // ノートを開く URL の土台 (https://qr.tommie.jp)
  readonly origin: string
}

export const TIMEZONE = 'Asia/Tokyo'
// list_events が一度に引ける日数。予定が多い月でも CALENDAR_ROW_LIMIT に収まる幅
export const MAX_LIST_DAYS = 93
export const MAX_FREE_TIME_DAYS = 14
const MAX_TITLE_LENGTH = 200
const MAX_NOTES_LENGTH = 4000
// get_event が返す本文の長さ。長いノートで応答を膨らませない
const MAX_MEMO_IN_RESPONSE = 4000

const DATE_HINT = 'YYYY-MM-DD (日本時間の日付)'
const TIME_HINT = 'HH:MM (日本時間、24 時間制)'

function nowView(now: Date): { today: string; now: string } {
  const parts = jstParts(now)
  return { today: parts.date, now: `${parts.date}T${parts.time}` }
}

function noteUrl(origin: string, itemId: string): string {
  return `${origin}/item/${itemId}`
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
}

function checkRange(from: string, to: string, maxDays: number): void {
  if (to < from) {
    throw new ToolError('to は from 以降の日付にしてください')
  }
  if (daysBetween(from, to) > maxDays) {
    throw new ToolError(`一度に扱えるのは ${maxDays} 日までです。期間を分けて呼んでください`)
  }
}

// 一覧の 1 件 (DB の派生列から)。終日なら endDate は最終日 (含む)
// 一覧・空き時間探しが引く式。必ず #予定 で絞る (同意の画面の「予定でないノートには
// 触れません」を守る。eventScope.ts の eventOnlyQuery)
function scopedToEvents(query: string): string {
  const scoped = eventOnlyQuery(query)
  if (scoped === null) {
    throw new ToolError('query の括弧が合っていません。括弧を閉じるか、括弧を使わない式にしてください')
  }
  return scoped
}

function listedEvent(event: EventDto, origin: string): Record<string, unknown> {
  const start = jstParts(new Date(event.start))
  const endAt = new Date(event.end)
  if (event.allDay) {
    // 終日の end は最終日の翌 00:00 (event/eventTime.ts の eventSpan)
    const last = addDays(jstParts(endAt).date, -1)
    return {
      itemId: event.itemId,
      title: redactSecrets(event.title),
      allDay: true,
      startDate: start.date,
      endDate: last < start.date ? start.date : last,
      done: event.done === true,
      cancelled: event.cancelled === true,
      priority: event.priority ?? 'normal',
      url: noteUrl(origin, event.itemId),
    }
  }
  const end = jstParts(endAt)
  return {
    itemId: event.itemId,
    title: redactSecrets(event.title),
    allDay: false,
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
    done: event.done === true,
    cancelled: event.cancelled === true,
    priority: event.priority ?? 'normal',
    url: noteUrl(origin, event.itemId),
  }
}

interface LoadedEvent {
  note: EventNote
  fields: EventFields
}

// itemId のノートを予定として読む。予定でなければ断る
async function loadEvent(ctx: CalendarToolContext, itemId: string): Promise<LoadedEvent> {
  const note = await ctx.repo.getNote(itemId)
  if (note === null || note.deleted) {
    throw new ToolError('その itemId の予定は見つかりません (ゴミ箱に移したか、無い予定です)')
  }
  if (!note.tags.includes(EVENT_TAG)) {
    throw new ToolError(`そのノートは予定 (#${EVENT_TAG}) ではないので、ここからは触れません`)
  }
  const fields = parseEvent(extractProps(note.memo))
  if (fields === null) {
    throw new ToolError('そのノートの日時が読めません。QR ノートで本文を直してください')
  }
  return { note, fields }
}

// 本文から組んだ予定の姿 (get_event・add_event・update_event が返す)
function memoView(itemId: string, memo: string, origin: string): Record<string, unknown> {
  const props = extractProps(memo)
  const fields = parseEvent(props)
  return {
    itemId,
    title: eventTitleOf(redactSecrets(memo)),
    allDay: fields?.start === null,
    date: fields?.date ?? null,
    endDate: fields?.until ?? fields?.date ?? null,
    start: fields?.start ?? null,
    // 終わりを書いていない予定は、始まりから 1 時間とみなされる
    end: fields?.end ?? null,
    done: isEventDone(props),
    cancelled: isEventCancelled(props),
    priority: eventPriority(props),
    url: noteUrl(origin, itemId),
  }
}

function validMemo(memo: string): void {
  if (memo.length > MAX_TEXT_LENGTH) {
    throw new ToolError(`本文が長すぎます (${MAX_TEXT_LENGTH} 文字まで)`)
  }
  if (parseEvent(extractProps(memo)) === null) {
    throw new ToolError('その日時では予定として読めません。終わりは始まりより後にしてください')
  }
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const

const listEvents: McpTool<CalendarToolContext> = {
  name: 'list_events',
  title: '予定を見る',
  description:
    'QR ノートの予定を期間で一覧する。from から to まで (両端を含む、最大 93 日) に掛かる予定を返す。' +
    '日付は日本時間。応答の today と now は日本時間の今日と今で、「今日」「明日」「来週」はここから数える。' +
    '書き換え・削除の前に、この一覧で itemId を確かめる。',
  inputSchema: {
    type: 'object',
    properties: {
      from: { type: 'string', description: `最初の日。${DATE_HINT}` },
      to: { type: 'string', description: `最後の日 (含む)。省くと from と同じ日。${DATE_HINT}` },
      query: {
        type: 'string',
        description: 'QR ノートの検索式で絞る (例: "#仕事"、"歯医者")。省くと全部の予定',
      },
      include_done: { type: 'boolean', description: '済みとキャンセルした予定も含めるか。省くと true' },
    },
    required: ['from'],
    additionalProperties: false,
  },
  annotations: { title: '予定を見る', ...READ_ONLY, idempotentHint: true },
  async run(args, ctx) {
    rejectUnknownKeys(args, ['from', 'to', 'query', 'include_done'])
    const from = requiredDate(args, 'from')
    const to = optionalDate(args, 'to') ?? from
    checkRange(from, to, MAX_LIST_DAYS)
    const query = (optionalString(args, 'query', MAX_QUERY_LENGTH) ?? '').trim()
    const includeDone = optionalBoolean(args, 'include_done') ?? true
    const payload = await ctx.repo.listEvents(
      scopedToEvents(query),
      jstDate(from),
      jstDate(addDays(to, 1)),
    )
    const events = payload.events
      .filter((e) => includeDone || !isClosed(e))
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
      .map((e) => listedEvent(e, ctx.origin))
    return {
      timezone: TIMEZONE,
      ...nowView(ctx.now()),
      from,
      to,
      events,
      ...(payload.omitted > 0
        ? { omitted: payload.omitted, note: '件数の上限で載らなかった予定があります。期間を狭めてください' }
        : {}),
    }
  },
}

const getEvent: McpTool<CalendarToolContext> = {
  name: 'get_event',
  title: '予定の中身を見る',
  description: '予定 1 件の日時と本文 (メモ) を返す。itemId は list_events の値を使う。',
  inputSchema: {
    type: 'object',
    properties: { itemId: { type: 'string', description: 'list_events が返した itemId' } },
    required: ['itemId'],
    additionalProperties: false,
  },
  annotations: { title: '予定の中身を見る', ...READ_ONLY, idempotentHint: true },
  async run(args, ctx) {
    rejectUnknownKeys(args, ['itemId'])
    const { note } = await loadEvent(ctx, requiredItemId(args))
    // 暗号化した内容の参照は伏せる (ノートのツールと同じ。docs/138 §4-4)。
    // **伏せてから切る** — 先に切ると、途中で切れた参照が伏せられずに残る
    const shown = redactSecrets(note.memo)
    const truncated = shown.length > MAX_MEMO_IN_RESPONSE
    return {
      timezone: TIMEZONE,
      ...memoView(note.itemId, note.memo, ctx.origin),
      memo: truncated ? shown.slice(0, MAX_MEMO_IN_RESPONSE) : shown,
      ...(truncated ? { memoTruncated: true } : {}),
    }
  },
}

const addEvent: McpTool<CalendarToolContext> = {
  name: 'add_event',
  title: '予定を足す',
  description:
    'QR ノートに予定を 1 件足す (ノートを 1 つ作り #予定 を付ける)。start を省くと終日の予定。' +
    'end を省くと始まりから 1 時間。繰り返しの予定は作れない。日時は日本時間。',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: '題名 (200 文字まで)' },
      date: { type: 'string', description: `日付。${DATE_HINT}` },
      start: { type: 'string', description: `始まり。省くと終日。${TIME_HINT}` },
      end: { type: 'string', description: `終わり。start と同じ日のうち。${TIME_HINT}` },
      priority: { type: 'string', enum: [...PRIORITY_VALUES], description: '優先度 (高い順に highest・high・normal・low・lowest)。省くと normal' },
      notes: { type: 'string', description: '本文に添えるメモ (4000 文字まで)' },
    },
    required: ['title', 'date'],
    additionalProperties: false,
  },
  annotations: {
    title: '予定を足す',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  async run(args, ctx) {
    rejectUnknownKeys(args, ['title', 'date', 'start', 'end', 'priority', 'notes'])
    const title = requiredString(args, 'title', MAX_TITLE_LENGTH).trim()
    const date = requiredDate(args, 'date')
    const start = optionalTime(args, 'start') ?? null
    const end = optionalTime(args, 'end') ?? null
    if (start === null && end !== null) {
      throw new ToolError('end を渡すときは start も渡してください')
    }
    const priority = optionalPriority(args)
    const notes = (optionalString(args, 'notes', MAX_NOTES_LENGTH) ?? '').trim()
    assertWritableText(`${title}\n${notes}`)
    // query '' → タグは #予定 だけ
    const base = newEventMemo({ title, date, start, end, priority }, '')
    const memo = notes === '' ? base : `${base}\n${notes}\n`
    validMemo(memo)
    assertSafeBody('', memo)
    const itemId = await ctx.repo.createNote(memo)
    return { timezone: TIMEZONE, added: true, ...memoView(itemId, memo, ctx.origin) }
  },
}

interface EventChanges {
  title?: string
  date?: string
  start?: string
  end?: string
  allDay?: boolean
  priority?: EventPriority
  done?: boolean
  cancelled?: boolean
}

function hasChanges(changes: EventChanges): boolean {
  return Object.values(changes).some((v) => v !== undefined)
}

function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

function clockOf(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

// 始まりだけ変えたときは長さを保って終わりをずらす。日をまたぐなら終わりを外す
// (始まりから 1 時間とみなされる)。複数日の予定は最終日の終わりをそのまま残す
function shiftedEnd(fields: EventFields, start: string): string | null {
  if (fields.until !== null) {
    return fields.end
  }
  if (fields.start === null || fields.end === null) {
    return null
  }
  const end = minutesOf(start) + (minutesOf(fields.end) - minutesOf(fields.start))
  return end < 24 * 60 ? clockOf(end) : null
}

// 本文に変更を当てる。決まった所だけを書き換える (event/eventMemo.ts)
export function applyChanges(memo: string, fields: EventFields, changes: EventChanges, today: string): string {
  let next = memo
  if (changes.date !== undefined) {
    next = moveEventDate(next, changes.date)
  }
  if (changes.allDay === true) {
    next = setEventTime(next, null, null)
  } else if (changes.start !== undefined || changes.end !== undefined) {
    const start = changes.start ?? fields.start
    if (start === null) {
      throw new ToolError('終日の予定に時刻を付けるときは start も渡してください')
    }
    const end = changes.end ?? (changes.start !== undefined ? shiftedEnd(fields, start) : fields.end)
    next = setEventTime(next, start, end)
  }
  if (changes.title !== undefined) {
    next = setEventTitle(next, changes.title)
  }
  if (changes.priority !== undefined) {
    next = setEventPriority(next, changes.priority)
  }
  if (changes.done !== undefined) {
    next = setEventDone(next, changes.done ? today : null)
  }
  if (changes.cancelled !== undefined) {
    next = setEventCancelled(next, changes.cancelled ? today : null)
  }
  return next
}

function readChanges(args: Record<string, unknown>): EventChanges {
  const title = optionalString(args, 'title', MAX_TITLE_LENGTH)
  if (title !== undefined && title.trim() === '') {
    throw new ToolError('title を空にはできません')
  }
  assertWritableText(title ?? '')
  const changes: EventChanges = {
    title: title?.trim(),
    date: optionalDate(args, 'date'),
    start: optionalTime(args, 'start'),
    end: optionalTime(args, 'end'),
    allDay: optionalBoolean(args, 'all_day'),
    priority: optionalPriority(args),
    done: optionalBoolean(args, 'done'),
    cancelled: optionalBoolean(args, 'cancelled'),
  }
  if (changes.done === true && changes.cancelled === true) {
    throw new ToolError('done と cancelled は、どちらか片方だけを true にしてください')
  }
  if (changes.allDay === true && (changes.start !== undefined || changes.end !== undefined)) {
    throw new ToolError('all_day を true にするときは start と end を渡さないでください')
  }
  if (changes.allDay === false && changes.start === undefined) {
    throw new ToolError('all_day を false にするときは start を渡してください')
  }
  if (!hasChanges(changes)) {
    throw new ToolError('変える項目を 1 つ以上渡してください')
  }
  return changes
}

// 読んでから書くまでに QR ノートで書き換えられたら、読み直して 1 度だけやり直す
const UPDATE_ATTEMPTS = 2

const updateEvent: McpTool<CalendarToolContext> = {
  name: 'update_event',
  title: '予定を変える',
  description:
    '予定 1 件の題名・日付・時刻・優先度・済み・キャンセルを変える。渡した項目だけを変え、本文のほかの行は残す。' +
    'start だけ変えると長さを保って end もずらす。all_day=true で終日にする。日時は日本時間。',
  inputSchema: {
    type: 'object',
    properties: {
      itemId: { type: 'string', description: 'list_events が返した itemId' },
      title: { type: 'string', description: '新しい題名' },
      date: { type: 'string', description: `新しい日付。${DATE_HINT}` },
      start: { type: 'string', description: `新しい始まり。${TIME_HINT}` },
      end: { type: 'string', description: `新しい終わり。${TIME_HINT}` },
      all_day: { type: 'boolean', description: 'true で終日の予定にする (時刻を外す)' },
      priority: { type: 'string', enum: [...PRIORITY_VALUES], description: '高い順に highest・high・normal・low・lowest' },
      done: { type: 'boolean', description: 'true で済みにする (今日の日付で印を付ける)。false で戻す' },
      cancelled: { type: 'boolean', description: 'true で予定をキャンセルにする (消さずに印を付ける)。false で取り消す' },
    },
    required: ['itemId'],
    additionalProperties: false,
  },
  annotations: {
    title: '予定を変える',
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  async run(args, ctx) {
    rejectUnknownKeys(args, ['itemId', 'title', 'date', 'start', 'end', 'all_day', 'priority', 'done', 'cancelled'])
    const itemId = requiredItemId(args)
    const changes = readChanges(args)
    const today = jstParts(ctx.now()).date
    for (let attempt = 1; attempt <= UPDATE_ATTEMPTS; attempt++) {
      const { note, fields } = await loadEvent(ctx, itemId)
      const memo = applyChanges(note.memo, fields, changes, today)
      if (memo === note.memo) {
        return { timezone: TIMEZONE, updated: false, ...memoView(itemId, memo, ctx.origin) }
      }
      validMemo(memo)
      assertSafeBody(note.memo, memo)
      const result = await ctx.repo.updateNote(itemId, memo, note.updatedAt)
      if (result === 'ok') {
        return { timezone: TIMEZONE, updated: true, ...memoView(itemId, memo, ctx.origin) }
      }
      if (result === 'missing') {
        throw new ToolError('その itemId の予定は見つかりません')
      }
      if (result === 'historyFailed') {
        throw new ToolError('いまの本文を履歴に残せなかったので、書き換えていません')
      }
    }
    throw new ToolError('QR ノートで同時に書き換えられているので変えられませんでした。少しおいてやり直してください')
  },
}

const deleteEvent: McpTool<CalendarToolContext> = {
  name: 'delete_event',
  title: '予定を消す',
  description: '予定 1 件をゴミ箱へ移す。QR ノートのゴミ箱から戻せる。itemId は list_events の値を使う。',
  inputSchema: {
    type: 'object',
    properties: { itemId: { type: 'string', description: 'list_events が返した itemId' } },
    required: ['itemId'],
    additionalProperties: false,
  },
  annotations: {
    title: '予定を消す',
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  async run(args, ctx) {
    rejectUnknownKeys(args, ['itemId'])
    const { note } = await loadEvent(ctx, requiredItemId(args))
    await ctx.repo.trashNote(note.itemId)
    return {
      trashed: true,
      itemId: note.itemId,
      title: eventTitleOf(redactSecrets(note.memo)),
      note: 'ゴミ箱に移しました。QR ノートのゴミ箱から戻せます',
    }
  },
}

const findFreeTime: McpTool<CalendarToolContext> = {
  name: 'find_free_time',
  title: '空き時間を探す',
  description:
    '期間 (最大 14 日) のうち、時刻のある予定が入っていない時間を探す。済みの予定と終日の予定は時間を塞がない ' +
    '(終日の予定は allDayEvents に並べる)。今より前は探さない。日時は日本時間。',
  inputSchema: {
    type: 'object',
    properties: {
      from: { type: 'string', description: `最初の日。${DATE_HINT}` },
      to: { type: 'string', description: `最後の日 (含む)。省くと from と同じ日。${DATE_HINT}` },
      duration_minutes: { type: 'integer', minimum: 5, maximum: 1440, description: '要る長さ (分)。省くと 60' },
      day_start: { type: 'string', description: '1 日のうち探し始める時刻。省くと 09:00' },
      day_end: { type: 'string', description: '1 日のうち探し終える時刻。省くと 18:00 (24:00 まで)' },
    },
    required: ['from'],
    additionalProperties: false,
  },
  annotations: { title: '空き時間を探す', ...READ_ONLY, idempotentHint: true },
  async run(args, ctx) {
    rejectUnknownKeys(args, ['from', 'to', 'duration_minutes', 'day_start', 'day_end'])
    const from = requiredDate(args, 'from')
    const to = optionalDate(args, 'to') ?? from
    checkRange(from, to, MAX_FREE_TIME_DAYS)
    const durationMinutes = optionalInteger(args, 'duration_minutes', 5, 1440) ?? 60
    const dayStartMinutes = optionalClockMinutes(args, 'day_start', 9 * 60)
    const dayEndMinutes = optionalClockMinutes(args, 'day_end', 18 * 60)
    if (dayEndMinutes <= dayStartMinutes) {
      throw new ToolError('day_end は day_start より後にしてください')
    }
    const now = ctx.now()
    const payload = await ctx.repo.listEvents(
      scopedToEvents(''),
      jstDate(from),
      jstDate(addDays(to, 1)),
    )
    const active = payload.events.filter((e) => !isClosed(e))
    const busy = active
      .filter((e) => !e.allDay)
      .map((e) => ({ start: new Date(e.start), end: new Date(e.end) }))
    const slots = findFreeSlots(busy, { from, to, dayStartMinutes, dayEndMinutes, durationMinutes, now })
    const allDayEvents = active.filter((e) => e.allDay).map((e) => listedEvent(e, ctx.origin))
    return {
      timezone: TIMEZONE,
      ...nowView(now),
      from,
      to,
      durationMinutes,
      slots,
      allDayEvents,
      ...(payload.omitted > 0
        ? { omitted: payload.omitted, note: '件数の上限で読めなかった予定があります。空きが正しくないかもしれません' }
        : {}),
    }
  },
}

export const CALENDAR_TOOLS: readonly McpTool<CalendarToolContext>[] = [
  listEvents,
  getEvent,
  addEvent,
  updateEvent,
  deleteEvent,
  findFreeTime,
]

export const CALENDAR_SERVER_INSTRUCTIONS =
  'QR ノート (個人のメモ帳) の予定を読み書きする。日時はすべて日本時間 (Asia/Tokyo)。' +
  '日付は YYYY-MM-DD、時刻は 24 時間制の HH:MM で渡す。「今日」「明日」は list_events や ' +
  'find_free_time が返す today から数える。予定を変える・消すときは、先に list_events で ' +
  '対象の itemId を確かめる。消した予定は QR ノートのゴミ箱から戻せる。'
