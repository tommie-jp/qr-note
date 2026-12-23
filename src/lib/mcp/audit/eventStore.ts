// MCP の出来事の控えの読み書き (docs/142 §2)。
//
// **記録の失敗で本来の処理を止めない** (logMcpEvent・mergeMcpEvent は投げない)。
// ただし書き込みの前に置く行 (insertMcpEvent) は投げる — 記録できない書き込みは
// させない (control/toolGate.ts)
import 'server-only'
import { Prisma } from '@/generated/prisma/client'
import { prisma } from '../../db'
import { ALERT_QUERY, KEPT_KINDS, PROBLEM_KINDS, type McpEventKind, type McpLogFilter } from './events'

export interface NewMcpEvent {
  readonly kind: McpEventKind
  // 相手が分からない出来事は ''
  readonly userName: string
  readonly ip?: string
  readonly clientName?: string | null
  readonly grantId?: string | null
  readonly tool?: string | null
  readonly itemId?: string | null
  readonly detail?: string | null
  readonly isWrite?: boolean
  readonly ok?: boolean | null
}

export const PAGE_SIZE = 50
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000
const MERGE_WINDOW_MS = 60 * 60 * 1000
const MAX_ROWS = 20_000

// 制御文字と書字方向の指定は空白にする。NUL は Postgres が断るので、残すと行が
// 丸ごと残らない (相手が入れた文字で記録を消せる)
const clip = (value: string | null | undefined, max: number): string | null =>
  value === null || value === undefined ? null : value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').slice(0, max)

function rowOf(event: NewMcpEvent, now: Date): Prisma.McpEventCreateInput {
  return {
    kind: event.kind,
    userName: event.userName,
    ip: clip(event.ip, 45) ?? '',
    clientName: clip(event.clientName, 100),
    grantId: clip(event.grantId, 64),
    tool: clip(event.tool, 100),
    itemId: clip(event.itemId, 64),
    detail: clip(event.detail, 200),
    isWrite: event.isWrite ?? false,
    ok: event.ok === undefined ? true : event.ok,
    createdAt: now,
    lastAt: now,
  }
}

export async function insertMcpEvent(event: NewMcpEvent, now: Date = new Date()): Promise<string> {
  const row = await prisma.mcpEvent.create({ data: rowOf(event, now), select: { id: true } })
  return row.id
}

async function quietly(work: () => Promise<unknown>): Promise<void> {
  try {
    await work()
  } catch (error) {
    console.error('MCP の記録に失敗しました', error)
  }
}

export async function logMcpEvent(event: NewMcpEvent, now: Date = new Date()): Promise<void> {
  await quietly(() => insertMcpEvent(event, now))
}

// 連打されうる出来事 (認証の失敗など) は、同じ中身を、最初の 1 件から 1 時間の間 1 行に
// まとめて数える (枠を延ばさないので、回数は「1 時間の件数」)。
// **送信元では分けない** (行には最後の送信元を残す)。誰でも起こせる出来事なので、
// IP を変えながら叩かれても行が増えず、本物の記録が押し出されないようにする
export async function mergeMcpEvent(event: NewMcpEvent, now: Date = new Date()): Promise<void> {
  await quietly(async () => {
    const same = await prisma.mcpEvent.findFirst({
      where: {
        kind: event.kind,
        userName: event.userName,
        grantId: clip(event.grantId, 64),
        ok: event.ok === undefined ? true : event.ok,
        isWrite: event.isWrite ?? false,
        tool: clip(event.tool, 100),
        detail: clip(event.detail, 200),
        createdAt: { gt: new Date(now.getTime() - MERGE_WINDOW_MS) },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    })
    if (same === null) {
      await insertMcpEvent(event, now)
      return
    }
    await prisma.mcpEvent.update({
      where: { id: same.id },
      data: { count: { increment: 1 }, ip: clip(event.ip, 45) ?? '', lastAt: now },
    })
  })
}

export async function finishMcpEvent(
  id: string,
  result: { ok: boolean | null; itemId: string | null; detail: string | null },
): Promise<void> {
  await quietly(() =>
    prisma.mcpEvent.update({
      where: { id },
      data: { ok: result.ok, itemId: clip(result.itemId, 64), detail: clip(result.detail, 200) },
    }),
  )
}

// since より後の書き込み。失敗は数えず、実行の途中 (ok が null) は数える
export async function countRecentWrites(userName: string, since: Date): Promise<number> {
  return prisma.mcpEvent.count({
    where: {
      userName,
      isWrite: true,
      createdAt: { gt: since },
      OR: [{ ok: true }, { ok: null }],
    },
  })
}

function filterWhere(filter: McpLogFilter): Prisma.McpEventWhereInput {
  switch (filter) {
    case 'writes':
      return { isWrite: true }
    case 'problems':
      return { OR: [{ ok: false }, { kind: { in: [...PROBLEM_KINDS] } }] }
    default:
      return {}
  }
}

export async function listMcpEvents({
  userNames,
  filter,
  page,
  pageSize = PAGE_SIZE,
}: {
  userNames: readonly string[]
  filter: McpLogFilter
  page: number
  pageSize?: number
}) {
  const rows = await prisma.mcpEvent.findMany({
    where: { AND: [{ userName: { in: [...userNames] } }, filterWhere(filter)] },
    orderBy: [{ lastAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize + 1,
  })
  return { events: rows.slice(0, pageSize), hasMore: rows.length > pageSize }
}

export async function lastUseByGrant(
  userName: string,
  grantIds: readonly string[],
): Promise<Map<string, { at: Date; ip: string }>> {
  if (grantIds.length === 0) {
    return new Map()
  }
  // Prisma の distinct は当たる行を全部読んでから絞るので、SQL で 1 行ずつ取る
  const rows = await prisma.$queryRaw<{ grant_id: string; last_at: Date; ip: string }[]>`
    SELECT DISTINCT ON (grant_id) grant_id, last_at, ip
    FROM mcp_events
    WHERE user_name = ${userName} AND grant_id IN (${Prisma.join([...grantIds])})
    ORDER BY grant_id, last_at DESC`
  return new Map(rows.map((row) => [row.grant_id, { at: row.last_at, ip: row.ip }]))
}

// since より後に、メニューに印を出す出来事があるか (events.ts の isAlertEvent と同じ線)
export async function hasAlertSince(userNames: readonly string[], since: Date): Promise<boolean> {
  const row = await prisma.mcpEvent.findFirst({
    where: {
      userName: { in: [...userNames] },
      lastAt: { gt: since },
      OR: [
        { kind: { in: [...ALERT_QUERY.always] } },
        { kind: { in: [...ALERT_QUERY.burst] }, count: { gte: ALERT_QUERY.burstCount } },
      ],
    },
    select: { id: true },
  })
  return row !== null
}

// 件数で消してよい行。書き込みと接続まわりは期間 (90 日) でだけ消す — 読み取りを
// 大量に流して、書き込みの跡や同意の記録を押し出せないように。上限の数え (30 回) も
// この行を数えるので、消えると数え直しになる
const ROUTINE: Prisma.McpEventWhereInput = {
  NOT: {
    OR: [{ isWrite: true, OR: [{ ok: true }, { ok: null }] }, { kind: { in: [...KEPT_KINDS] } }],
  },
}

export async function pruneMcpEvents(now: Date = new Date(), maxRoutineRows: number = MAX_ROWS): Promise<void> {
  await quietly(async () => {
    await prisma.mcpEvent.deleteMany({ where: { lastAt: { lt: new Date(now.getTime() - RETENTION_MS) } } })
    const oldestKept = await prisma.mcpEvent.findMany({
      where: ROUTINE,
      orderBy: { lastAt: 'desc' },
      skip: maxRoutineRows - 1,
      take: 1,
      select: { lastAt: true },
    })
    if (oldestKept.length > 0) {
      await prisma.mcpEvent.deleteMany({ where: { AND: [ROUTINE, { lastAt: { lt: oldestKept[0].lastAt } }] } })
    }
  })
}
