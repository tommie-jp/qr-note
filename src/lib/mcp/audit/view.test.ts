import { beforeEach, describe, expect, test, vi } from 'vitest'
import { loadConnections, loadMcpEvents, tryLoadMcpEvents } from './view'

// 画面に出す形への直し (docs/142 §5)。DB は使わず、読み先を差し替える
const mocks = vi.hoisted(() => ({
  findItems: vi.fn(),
  listGrants: vi.fn(),
  listMcpEvents: vi.fn(),
  lastUseByGrant: vi.fn(),
}))

vi.mock('../../db', () => ({ prisma: { item: { findMany: mocks.findItems } } }))
vi.mock('../../oauth/store', () => ({ listGrants: mocks.listGrants }))
vi.mock('./eventStore', () => ({
  listMcpEvents: mocks.listMcpEvents,
  lastUseByGrant: mocks.lastUseByGrant,
  hasAlertSince: vi.fn(),
}))
vi.mock('../control/state', () => ({ readMcpSeenAt: vi.fn() }))

const ITEM = '019b0000-0000-7000-8000-000000000001'
const AT = new Date('2026-12-23T00:00:00Z')

const eventRow = {
  id: 'e1',
  kind: 'call',
  lastAt: AT,
  tool: 'update_note',
  ok: true,
  clientName: 'Claude',
  ip: '160.79.104.1',
  itemId: ITEM,
  detail: null,
  count: 1,
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.listMcpEvents.mockResolvedValue({ events: [eventRow], hasMore: false })
  mocks.findItems.mockResolvedValue([])
})

describe('loadMcpEvents', () => {
  test('ゴミ箱に入れたノートはリンクにしない', async () => {
    const { events } = await loadMcpEvents('me', { filter: 'all', page: 1 })

    expect(mocks.findItems).toHaveBeenCalledWith(
      expect.objectContaining({ where: { itemId: { in: [ITEM] }, deletedAt: null } }),
    )
    expect(events[0].note).toBeNull()
  })

  test('残っているノートは題つきのリンクにする', async () => {
    mocks.findItems.mockResolvedValue([{ itemId: ITEM, title: '回路のメモ' }])

    const { events } = await loadMcpEvents('me', { filter: 'all', page: 1 })

    expect(events[0].note).toEqual({ itemId: ITEM, title: '回路のメモ' })
  })
})

describe('記録が読めないとき', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  test('一覧は null にして、画面は出せるようにする', async () => {
    mocks.listMcpEvents.mockRejectedValue(new Error('no table'))

    expect(await tryLoadMcpEvents('me', { filter: 'all', page: 1 })).toBeNull()
  })

  test('接続は一覧に残して、切れるようにする', async () => {
    mocks.listGrants.mockResolvedValue([{ grantId: 'g1', clientName: 'Claude', scope: '', connectedAt: AT }])
    mocks.lastUseByGrant.mockRejectedValue(new Error('no table'))

    const connections = await loadConnections('me')

    expect(connections.map((c) => [c.grantId, c.lastUsed])).toEqual([['g1', null]])
  })
})
