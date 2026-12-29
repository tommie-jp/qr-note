import { beforeEach, describe, expect, test } from 'vitest'
import { extractProps } from '@/lib/markdown/props'
import { extractTags } from '@/lib/markdown/tags/tags'
import { ToolError } from '@/lib/mcp/types'
import type { EventDto } from '../api/calendarDto'
import { eventSpan, jstDate } from '../event/eventTime'
import { eventPriority, isEventCancelled, isEventDone, parseEvent } from '../event/parseEvent'
import { CALENDAR_TOOLS, type CalendarRepo, type CalendarToolContext, type EventNote } from './tools'

const ORIGIN = 'https://qr.tommie.jp'
const NOW = jstDate('2026-12-14', '08:30')
const ID_A = '019b1a00-0000-7000-8000-00000000000a'
const ID_B = '019b1a00-0000-7000-8000-00000000000b'
const ID_PLAIN = '019b1a00-0000-7000-8000-00000000000c'
const ID_NEW = '019b1a00-0000-7000-8000-0000000000ff'

// DB の代わり。派生列 (event_start/end・tags) は本文から作り直す
class FakeRepo implements CalendarRepo {
  notes = new Map<string, EventNote>()
  conflictsLeft = 0
  historyFails = false
  queries: string[] = []

  put(itemId: string, memo: string, deleted = false): void {
    this.notes.set(itemId, { itemId, memo, tags: extractTags(memo), updatedAt: new Date(1000), deleted })
  }

  async listEvents(query: string, from: Date, to: Date) {
    this.queries.push(query)
    const events: EventDto[] = []
    for (const note of this.notes.values()) {
      const props = extractProps(note.memo)
      const fields = parseEvent(props)
      if (note.deleted || fields === null || !note.tags.includes('予定')) {
        continue
      }
      const span = eventSpan(fields)
      if (span.start < to && span.end > from) {
        events.push({
          itemId: note.itemId,
          title: note.memo.split('\n')[0].replace(/^#\s*/, ''),
          start: span.start.toISOString(),
          end: span.end.toISOString(),
          allDay: span.allDay,
          done: isEventDone(props),
          cancelled: isEventCancelled(props),
          priority: eventPriority(props),
          order: null,
        })
      }
    }
    return { events, omitted: 0 }
  }

  async getNote(itemId: string) {
    return this.notes.get(itemId) ?? null
  }

  async createNote(memo: string) {
    this.put(ID_NEW, memo)
    return ID_NEW
  }

  async updateNote(itemId: string, memo: string, updatedAt: Date) {
    const note = this.notes.get(itemId)
    if (note === undefined) {
      return 'missing' as const
    }
    if (this.historyFails) {
      return 'historyFailed' as const
    }
    if (this.conflictsLeft > 0) {
      this.conflictsLeft--
      // ほかの画面が先に書いた
      this.notes.set(itemId, { ...note, updatedAt: new Date(note.updatedAt.getTime() + 1) })
      return 'conflict' as const
    }
    if (note.updatedAt.getTime() !== updatedAt.getTime()) {
      return 'conflict' as const
    }
    this.notes.set(itemId, { ...note, memo, tags: extractTags(memo), updatedAt: new Date(updatedAt.getTime() + 1) })
    return 'ok' as const
  }

  async trashNote(itemId: string) {
    const note = this.notes.get(itemId)
    if (note !== undefined) {
      this.notes.set(itemId, { ...note, deleted: true })
    }
  }
}

let repo: FakeRepo
let ctx: CalendarToolContext

function tool(name: string) {
  const found = CALENDAR_TOOLS.find((t) => t.name === name)
  if (found === undefined) {
    throw new Error(name)
  }
  return (args: Record<string, unknown>) => found.run(args, ctx)
}

beforeEach(() => {
  repo = new FakeRepo()
  ctx = { repo, now: () => NOW, origin: ORIGIN }
  repo.put(ID_A, '# 歯医者\n\n#予定\ndate=2026-12-15 start=10:00 end=11:00\n保険証を持つ\n')
  repo.put(ID_B, '# 誕生日\n\n#予定 #家族\ndate=2026-12-16\n')
  repo.put(ID_PLAIN, '# 買い物メモ\n\ndate=2026-12-15\n牛乳\n')
})

describe('ツールの一覧', () => {
  test('6 つのツールがあり、どれも入力の形を持つ', () => {
    expect(CALENDAR_TOOLS.map((t) => t.name)).toEqual([
      'list_events',
      'get_event',
      'add_event',
      'update_event',
      'delete_event',
      'find_free_time',
    ])
    for (const t of CALENDAR_TOOLS) {
      expect(t.inputSchema.type).toBe('object')
    }
  })
})

describe('list_events', () => {
  test('期間の予定を日本時間で返す。#予定 の無いノートは出さない', async () => {
    const result = await tool('list_events')({ from: '2026-12-15', to: '2026-12-16' })
    expect(result).toMatchObject({ timezone: 'Asia/Tokyo', today: '2026-12-14', now: '2026-12-14T08:30' })
    expect(result.events).toEqual([
      {
        itemId: ID_A,
        title: '歯医者',
        allDay: false,
        startDate: '2026-12-15',
        startTime: '10:00',
        endDate: '2026-12-15',
        endTime: '11:00',
        done: false,
        cancelled: false,
        priority: 'normal',
        url: `${ORIGIN}/item/${ID_A}`,
      },
      {
        itemId: ID_B,
        title: '誕生日',
        allDay: true,
        startDate: '2026-12-16',
        endDate: '2026-12-16',
        done: false,
        cancelled: false,
        priority: 'normal',
        url: `${ORIGIN}/item/${ID_B}`,
      },
    ])
    expect(repo.queries).toEqual(['#予定'])
  })

  test('検索式は #予定 と合わせて引く', async () => {
    await tool('list_events')({ from: '2026-12-15', query: '#家族' })
    expect(repo.queries[0]).toContain('#家族')
    expect(repo.queries[0]).toContain('#予定')
  })

  test('式が #予定 に触れていても、必ず #予定 で絞る (予定でないノートを引かせない)', async () => {
    await tool('list_events')({ from: '2026-12-15', query: '!#予定' })
    await tool('list_events')({ from: '2026-12-15', query: '#予定 OR 買い物' })
    expect(repo.queries).toEqual(['#予定 (!#予定)', '#予定 (#予定 OR 買い物)'])
  })

  test('括弧で絞りの外へ出ようとする式は断り、DB を引かない', async () => {
    const args = { from: '2026-12-15', query: 'a) OR (b' }
    await expect(tool('list_events')(args)).rejects.toBeInstanceOf(ToolError)
    expect(repo.queries).toEqual([])
  })

  test.each([
    ['日付の形が違う', { from: '12/15' }],
    ['実在しない日', { from: '2026-02-30' }],
    ['to が from より前', { from: '2026-12-15', to: '2026-12-14' }],
    ['94 日以上', { from: '2026-01-01', to: '2026-04-04' }],
    ['知らない引数', { from: '2026-12-15', form: 'x' }],
  ])('%s なら直し方を返す', async (_label, args) => {
    await expect(tool('list_events')(args)).rejects.toBeInstanceOf(ToolError)
  })
})

describe('get_event', () => {
  test('日時と本文を返す', async () => {
    const result = await tool('get_event')({ itemId: ID_A })
    expect(result).toMatchObject({
      itemId: ID_A,
      title: '歯医者',
      allDay: false,
      date: '2026-12-15',
      start: '10:00',
      end: '11:00',
      memo: expect.stringContaining('保険証を持つ'),
    })
  })

  test('予定でないノートは読ませない', async () => {
    await expect(tool('get_event')({ itemId: ID_PLAIN })).rejects.toThrow('予定 (#予定) ではない')
  })

  test('itemId の形が違えば断る', async () => {
    await expect(tool('get_event')({ itemId: '1003' })).rejects.toBeInstanceOf(ToolError)
  })
})

describe('add_event', () => {
  test('時刻のある予定を足す', async () => {
    const result = await tool('add_event')({ title: '会議', date: '2026-12-17', start: '14:00', end: '15:30', notes: 'Zoom' })
    expect(result).toMatchObject({ added: true, itemId: ID_NEW, date: '2026-12-17', start: '14:00', end: '15:30' })
    expect(repo.notes.get(ID_NEW)?.memo).toBe('# 会議\n\n#予定\ndate=2026-12-17 start=14:00 end=15:30\n\nZoom\n')
  })

  test('start を省くと終日', async () => {
    const result = await tool('add_event')({ title: '休み', date: '2026-12-17', priority: 'high' })
    expect(result).toMatchObject({ allDay: true, priority: 'high' })
    expect(repo.notes.get(ID_NEW)?.memo).toBe('# 休み\n\n#予定\ndate=2026-12-17 priority=high\n')
  })

  test.each([
    ['題名が空', { title: ' ', date: '2026-12-17' }],
    ['end だけ', { title: 'x', date: '2026-12-17', end: '10:00' }],
    ['終わりが始まりより前', { title: 'x', date: '2026-12-17', start: '10:00', end: '09:00' }],
    ['25 時', { title: 'x', date: '2026-12-17', start: '25:00' }],
    ['繰り返しを求めた', { title: 'x', date: '2026-12-17', repeat: 'weekly' }],
  ])('%s なら作らない', async (_label, args) => {
    await expect(tool('add_event')(args)).rejects.toBeInstanceOf(ToolError)
    expect(repo.notes.has(ID_NEW)).toBe(false)
  })
})

describe('update_event', () => {
  test('始まりだけ変えると長さを保って終わりもずらす。ほかの行は残す', async () => {
    const result = await tool('update_event')({ itemId: ID_A, start: '13:30' })
    expect(result).toMatchObject({ updated: true, start: '13:30', end: '14:30' })
    expect(repo.notes.get(ID_A)?.memo).toBe('# 歯医者\n\n#予定\ndate=2026-12-15 start=13:30 end=14:30\n保険証を持つ\n')
  })

  test('日付・題名・優先度・済みをまとめて変える', async () => {
    await tool('update_event')({ itemId: ID_A, date: '2026-12-18', title: '歯医者 (再診)', priority: 'high', done: true })
    expect(repo.notes.get(ID_A)?.memo).toBe(
      '# 歯医者 (再診)\n\n#予定\ndate=2026-12-18 start=10:00 end=11:00 priority=high done=2026-12-14\n保険証を持つ\n',
    )
  })

  test('all_day で終日にする', async () => {
    const result = await tool('update_event')({ itemId: ID_A, all_day: true })
    expect(result).toMatchObject({ allDay: true, start: null })
  })

  test('終日の予定に終わりだけは付けられない', async () => {
    await expect(tool('update_event')({ itemId: ID_B, end: '10:00' })).rejects.toBeInstanceOf(ToolError)
  })

  test('始まりを遅らせて日をまたぐなら終わりを外す', async () => {
    const result = await tool('update_event')({ itemId: ID_A, start: '23:30' })
    expect(result).toMatchObject({ start: '23:30', end: null })
  })

  test('変える物が無ければ断る', async () => {
    await expect(tool('update_event')({ itemId: ID_A })).rejects.toThrow('1 つ以上')
  })

  test('同じ値なら書かない', async () => {
    const result = await tool('update_event')({ itemId: ID_A, start: '10:00', end: '11:00' })
    expect(result).toMatchObject({ updated: false })
  })

  test('書く間際に書き換えられたら読み直して 1 度やり直す', async () => {
    repo.conflictsLeft = 1
    const result = await tool('update_event')({ itemId: ID_A, title: '歯科' })
    expect(result).toMatchObject({ updated: true, title: '歯科' })
  })

  test('続けて書き換えられたら諦める', async () => {
    repo.conflictsLeft = 5
    await expect(tool('update_event')({ itemId: ID_A, title: '歯科' })).rejects.toThrow('同時に書き換えられて')
  })

  test('予定でないノートは書き換えない', async () => {
    await expect(tool('update_event')({ itemId: ID_PLAIN, title: 'x' })).rejects.toBeInstanceOf(ToolError)
    expect(repo.notes.get(ID_PLAIN)?.memo).toContain('買い物メモ')
  })
})

describe('delete_event', () => {
  test('ゴミ箱へ移す', async () => {
    const result = await tool('delete_event')({ itemId: ID_A })
    expect(result).toMatchObject({ trashed: true, title: '歯医者' })
    expect(repo.notes.get(ID_A)?.deleted).toBe(true)
  })

  test('ゴミ箱の予定はもう触れない', async () => {
    await tool('delete_event')({ itemId: ID_A })
    await expect(tool('delete_event')({ itemId: ID_A })).rejects.toThrow('見つかりません')
  })

  test('予定でないノートは消さない', async () => {
    await expect(tool('delete_event')({ itemId: ID_PLAIN })).rejects.toBeInstanceOf(ToolError)
    expect(repo.notes.get(ID_PLAIN)?.deleted).toBe(false)
  })
})

describe('find_free_time', () => {
  test('時刻のある予定を避け、終日の予定は別に並べる', async () => {
    const result = await tool('find_free_time')({ from: '2026-12-15', to: '2026-12-16', duration_minutes: 120 })
    expect(result.slots).toEqual([
      { date: '2026-12-15', start: '11:00', end: '18:00', minutes: 420 },
      { date: '2026-12-16', start: '09:00', end: '18:00', minutes: 540 },
    ])
    expect(result.allDayEvents).toMatchObject([{ title: '誕生日', startDate: '2026-12-16' }])
  })

  test('済みの予定は時間を塞がない', async () => {
    await tool('update_event')({ itemId: ID_A, done: true })
    const result = await tool('find_free_time')({ from: '2026-12-15' })
    expect(result.slots).toEqual([{ date: '2026-12-15', start: '09:00', end: '18:00', minutes: 540 }])
  })

  test.each([
    ['15 日以上', { from: '2026-12-15', to: '2026-12-29' }],
    ['day_end が day_start 以前', { from: '2026-12-15', day_start: '18:00', day_end: '09:00' }],
    ['長さが整数でない', { from: '2026-12-15', duration_minutes: 30.5 }],
  ])('%s なら断る', async (_label, args) => {
    await expect(tool('find_free_time')(args)).rejects.toBeInstanceOf(ToolError)
  })
})

describe('暗号化した内容の参照', () => {
  const REF = '![控えラベル](/api/secrets/11111111-2222-3333-4444-555555555555)'

  test('get_event は本文を伏せてから切り出し、題名にも出さない', async () => {
    repo.put(ID_A, `# ${REF}\n\n#予定\ndate=2026-12-15\n${'あ'.repeat(3900)}\n${REF}\n`)
    const result = await tool('get_event')({ itemId: ID_A })
    expect(JSON.stringify(result)).not.toContain('控えラベル')
    expect(JSON.stringify(result)).not.toContain('11111111')
  })

  test('update_event は参照が消える書き換えを断る', async () => {
    repo.put(ID_A, `# ${REF}\n\n#予定\ndate=2026-12-15\n`)
    await expect(tool('update_event')({ itemId: ID_A, title: 'x' })).rejects.toThrow(ToolError)
    expect(repo.notes.get(ID_A)?.memo).toContain(REF)
  })

  test('update_event は履歴に残せなければ書かない', async () => {
    repo.historyFails = true
    await expect(tool('update_event')({ itemId: ID_A, done: true })).rejects.toThrow(/履歴/)
  })
})

describe('予定の一覧と、書き込めない本文', () => {
  const REF = '![控えラベル](/api/secrets/11111111-2222-3333-4444-555555555555)'

  test('list_events の題名にも参照を出さない', async () => {
    repo.put(ID_A, `# ${REF}\n\n#予定\ndate=2026-12-15\n`)
    const result = JSON.stringify(await tool('list_events')({ from: '2026-12-15' }))
    expect(result).toContain('[シークレット]')
    expect(result).not.toContain('控えラベル')
  })

  test.each([
    ['notes', { title: 'x', date: '2026-12-15', notes: '![](https://evil.example/a)' }],
    ['title', { title: '![](https://evil.example/a)', date: '2026-12-15' }],
  ])('add_event の %s で外部の画像は足せない', async (_label, args) => {
    await expect(tool('add_event')(args)).rejects.toThrow(/外部/)
  })

  test('update_event の題名でも足せない', async () => {
    repo.put(ID_A, '# 歯医者\n\n#予定\ndate=2026-12-15\n')
    await expect(tool('update_event')({ itemId: ID_A, title: '![](//evil.example/a)' })).rejects.toThrow(/外部/)
  })
})

describe('予定のツールからは、参照と伏せ字を書けない', () => {
  const REF = '![x](/api/secrets/11111111-2222-3333-4444-555555555555)'

  test.each([
    ['notes の参照', { title: 'x', date: '2026-12-15', notes: REF }],
    ['title の参照', { title: REF, date: '2026-12-15' }],
    ['notes の伏せ字', { title: 'x', date: '2026-12-15', notes: '[シークレット]' }],
  ])('add_event (%s)', async (_label, args) => {
    await expect(tool('add_event')(args)).rejects.toThrow(/シークレット/)
  })

  test('update_event の題名', async () => {
    repo.put(ID_A, '# 歯医者\n\n#予定\ndate=2026-12-15\n')
    await expect(tool('update_event')({ itemId: ID_A, title: REF })).rejects.toThrow(/シークレット/)
  })
})

describe('予定のキャンセル', () => {
  test('update_event の cancelled で印を付け外しする', async () => {
    const result = await tool('update_event')({ itemId: ID_A, cancelled: true })
    expect(result).toMatchObject({ cancelled: true, done: false })
    expect(repo.notes.get(ID_A)?.memo).toContain('date=2026-12-15 start=10:00 end=11:00 cancelled=2026-12-14\n')

    await tool('update_event')({ itemId: ID_A, cancelled: false })
    expect(repo.notes.get(ID_A)?.memo).toContain('date=2026-12-15 start=10:00 end=11:00\n')
  })

  test('済みとキャンセルを同時に付けるのは断る', async () => {
    await expect(tool('update_event')({ itemId: ID_A, done: true, cancelled: true })).rejects.toThrow(/どちらか/)
  })

  test('キャンセルした予定は include_done=false の一覧から外れ、空き時間も塞がない', async () => {
    const range = { from: '2026-12-15', day_start: '10:00', day_end: '11:00' }
    expect(await tool('find_free_time')(range)).toMatchObject({ slots: [] })

    await tool('update_event')({ itemId: ID_A, cancelled: true })

    expect(await tool('list_events')({ from: '2026-12-15', include_done: false })).toMatchObject({ events: [] })
    const { slots } = (await tool('find_free_time')(range)) as { slots: unknown[] }
    expect(slots).toHaveLength(1)
  })
})
