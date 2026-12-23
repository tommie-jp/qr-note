import { afterAll, beforeEach, describe, expect, test } from 'vitest'
import type * as Store from './eventStore'
import type { PrismaClient } from '@/generated/prisma/client'

// MCP の出来事の控え (docs/142) を実 DB で確かめる。門は store.test.ts と同じ
const runDbTests = !!process.env.DATABASE_URL && process.env.RUN_DB_TESTS === '1'

const USER = 'mcp-event-test'
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 23, 0, minutes))

describe.skipIf(!runDbTests)('MCP の出来事の控え (実 DB)', () => {
  let store: typeof Store
  let prisma: PrismaClient

  async function cleanUp(): Promise<void> {
    ;({ prisma } = await import('@/lib/db'))
    store = await import('./eventStore')
    await prisma.mcpEvent.deleteMany({ where: { userName: { in: [USER, ''] } } })
  }

  const list = (filter: 'all' | 'writes' | 'problems' = 'all', page = 1) =>
    store.listMcpEvents({ userNames: [USER], filter, page })

  beforeEach(cleanUp)
  afterAll(cleanUp)

  test('長い値は切り詰めて残す', async () => {
    await store.logMcpEvent({ kind: 'call', userName: USER, detail: 'あ'.repeat(500), clientName: 'c'.repeat(500) })

    const { events } = await list()
    expect(events[0].detail).toHaveLength(200)
    expect(events[0].clientName).toHaveLength(100)
  })

  test('同じ出来事は送信元が違っても 1 時間 1 行にまとめて数える', async () => {
    const event = { kind: 'bad_key' as const, userName: USER, ip: '160.79.104.1' }
    await store.mergeMcpEvent(event, at(0))
    await store.mergeMcpEvent(event, at(10))
    await store.mergeMcpEvent({ ...event, ip: '160.79.104.2' }, at(11))
    await store.mergeMcpEvent(event, at(120))

    const { events } = await list()
    // 0・10・11 分は 1 行 (送信元は最後の物)、120 分は次の行
    expect(events.map((e) => [e.ip, e.count])).toEqual([
      ['160.79.104.1', 1],
      ['160.79.104.2', 3],
    ])
  })

  test('まとめる枠は最初の 1 件から 1 時間で、延び続けない', async () => {
    const event = { kind: 'bad_key' as const, userName: USER }
    for (const minutes of [0, 50, 100, 150]) {
      await store.mergeMcpEvent(event, at(minutes))
    }

    expect((await list()).events.map((e) => e.count)).toEqual([2, 2])
  })

  test('制御文字と書字方向の指定は落として残す', async () => {
    await store.logMcpEvent({ kind: 'call', userName: USER, clientName: 'a\u0000b\u202Ec', detail: '1\n2\u0000' })

    const { events } = await list()
    expect(events[0].clientName).toBe('a b c')
    expect(events[0].detail).toBe('1 2 ')
  })

  test('件数の掃除は、書き込みと接続まわりの行を残す', async () => {
    // 件数の上限は表全体に効くので、空から始める (RUN_DB_TESTS は使い捨ての DB で流す)
    await prisma.mcpEvent.deleteMany({})
    await store.logMcpEvent({ kind: 'consent_allow', userName: USER }, at(0))
    await store.logMcpEvent({ kind: 'call', userName: USER, tool: '書く', isWrite: true }, at(1))
    await store.logMcpEvent({ kind: 'call', userName: USER, tool: '読む1' }, at(2))
    await store.logMcpEvent({ kind: 'call', userName: USER, tool: '読む2' }, at(3))
    await store.logMcpEvent({ kind: 'call', userName: USER, tool: '読む3' }, at(4))

    await store.pruneMcpEvents(at(5), 2)

    expect((await list()).events.map((e) => e.tool ?? e.kind)).toEqual(['読む3', '読む2', '書く', 'consent_allow'])
  })

  test('失敗は成功の行にまとめない', async () => {
    await store.logMcpEvent({ kind: 'register', userName: USER }, at(0))
    await store.mergeMcpEvent({ kind: 'register', userName: USER, ok: false }, at(1))

    const { events } = await list()
    expect(events.map((e) => [e.ok, e.count])).toEqual([
      [false, 1],
      [true, 1],
    ])
  })

  test('書き込みと、失敗・不審で絞り込める', async () => {
    await store.logMcpEvent({ kind: 'call', userName: USER, tool: '読む', ok: true }, at(1))
    await store.logMcpEvent({ kind: 'call', userName: USER, tool: '書く', isWrite: true, ok: true }, at(2))
    await store.logMcpEvent({ kind: 'call', userName: USER, tool: '読む', ok: false }, at(3))
    await store.logMcpEvent({ kind: 'token_reuse', userName: USER }, at(4))

    expect((await list('writes')).events.map((e) => e.tool)).toEqual(['書く'])
    expect((await list('problems')).events.map((e) => e.kind)).toEqual(['token_reuse', 'call'])
  })

  test('50 件ずつに分ける', async () => {
    for (let i = 0; i < 51; i += 1) {
      await store.logMcpEvent({ kind: 'call', userName: USER }, at(i))
    }

    expect((await list()).events).toHaveLength(50)
    expect((await list()).hasMore).toBe(true)
    expect((await list('all', 2)).events).toHaveLength(1)
    expect((await list('all', 2)).hasMore).toBe(false)
  })

  test('書き込みの数は、失敗を除き、実行の途中を含む', async () => {
    const write = { kind: 'call' as const, userName: USER, isWrite: true }
    await store.logMcpEvent({ ...write, ok: true }, at(1))
    await store.logMcpEvent({ ...write, ok: false }, at(2))
    const pending = await store.insertMcpEvent({ ...write, ok: null }, at(3))
    await store.logMcpEvent({ kind: 'call', userName: USER, ok: true }, at(4))

    expect(await store.countRecentWrites(USER, at(0))).toBe(2)
    await store.finishMcpEvent(pending, { ok: false, itemId: null, detail: '失敗' })
    expect(await store.countRecentWrites(USER, at(0))).toBe(1)
    expect(await store.countRecentWrites(USER, at(2))).toBe(0)
  })

  test('接続ごとの最後の利用を返す', async () => {
    await store.logMcpEvent({ kind: 'call', userName: USER, grantId: 'g1', ip: '1.1.1.1' }, at(1))
    await store.logMcpEvent({ kind: 'call', userName: USER, grantId: 'g1', ip: '2.2.2.2' }, at(5))

    const last = await store.lastUseByGrant(USER, ['g1', 'g2'])

    expect(last.get('g1')).toEqual({ at: at(5), ip: '2.2.2.2' })
    expect(last.has('g2')).toBe(false)
  })

  test('印を出す出来事が、見た後にあるかを答える', async () => {
    await store.logMcpEvent({ kind: 'consent_allow', userName: USER }, at(5))
    await store.logMcpEvent({ kind: 'call', userName: USER }, at(9))

    expect(await store.hasAlertSince([USER], at(4))).toBe(true)
    expect(await store.hasAlertSince([USER], at(6))).toBe(false)
  })

  test('90 日より古い行は掃除する', async () => {
    const now = at(0)
    await store.logMcpEvent({ kind: 'call', userName: USER, tool: '古い' }, new Date(now.getTime() - 91 * 86_400_000))
    await store.logMcpEvent({ kind: 'call', userName: USER, tool: '新しい' }, now)

    await store.pruneMcpEvents(now)

    expect((await list()).events.map((e) => e.tool)).toEqual(['新しい'])
  })
})
