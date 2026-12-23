import { beforeEach, describe, expect, test } from 'vitest'
import { ToolError, type McpTool } from '../types'
import { gateTools, type CallRecord, type ReadOnlyReason, type ToolGateDeps } from './toolGate'

let records: CallRecord[] = []
let finished: unknown[] = []
let ran: string[] = []
let readOnly: ReadOnlyReason | null = null
let writes = 0
let tripped = 0
let refusals = 0
let beginFails = false

const deps: ToolGateDeps = {
  readOnly: async () => readOnly,
  begin: async (record) => {
    if (beginFails) {
      throw new Error('DB が落ちている')
    }
    records.push(record)
    writes += 1
    return String(records.length)
  },
  finish: async (id, result) => {
    finished.push({ id, ...result })
  },
  record: async (record) => {
    records.push(record)
  },
  refused: async (record) => {
    records.push(record)
    refusals += 1
  },
  recentWrites: async () => writes,
  tripWriteLimit: async () => {
    tripped += 1
  },
}

const tool = (name: string, readOnlyHint: boolean, run?: McpTool<null>['run']): McpTool<null> => ({
  name,
  title: name === 'get' ? '読む' : '書く',
  description: '',
  inputSchema: {},
  annotations: { readOnlyHint },
  run:
    run ??
    (async () => {
      ran.push(name)
      return { itemId: 'note-1' }
    }),
})

const gated = (name: string, readOnlyHint: boolean, run?: McpTool<null>['run']) =>
  gateTools([tool(name, readOnlyHint, run)], deps)[0]

beforeEach(() => {
  records = []
  finished = []
  ran = []
  readOnly = null
  writes = 0
  tripped = 0
  refusals = 0
  beginFails = false
})

describe('ツールの門', () => {
  test('読み取りは実行して、結果のノートを記録する', async () => {
    await gated('get', true).run({ query: 'RC フィルタ' }, null)

    expect(records).toEqual([
      { tool: '読む', isWrite: false, ok: true, itemId: 'note-1', detail: 'RC フィルタ' },
    ])
  })

  test('書き込みは先に行を置き、終わったら結果を書く', async () => {
    await gated('put', false).run({ itemId: 'note-9' }, null)

    expect(records).toEqual([{ tool: '書く', isWrite: true, ok: null, itemId: 'note-9', detail: null }])
    // 結果の itemId を優先する (add_note は引数に無く、結果で分かる)
    expect(finished).toEqual([{ id: '1', ok: true, itemId: 'note-1', detail: null }])
  })

  test('readOnlyHint の無いツールは書き込みとして扱う', async () => {
    readOnly = 'manual'
    const unknown = { ...tool('put', false), annotations: undefined }

    await expect(gateTools([unknown], deps)[0].run({}, null)).rejects.toThrow(ToolError)
    expect(ran).toEqual([])
  })

  test('読み取り専用のときは書かずに断り、読み取りは通す', async () => {
    readOnly = 'manual'

    await expect(gated('put', false).run({}, null)).rejects.toThrow('読み取り専用')
    await gated('get', true).run({}, null)

    expect(ran).toEqual(['get'])
    // 断った書き込みは連打されうるので、まとめて記録する口へ
    expect(refusals).toBe(1)
    expect(records[0]).toMatchObject({ isWrite: true, ok: false, detail: '読み取り専用のため断りました' })
  })

  test('1 時間の上限までは書ける', async () => {
    writes = 29

    await gated('put', false).run({}, null)

    expect(ran).toEqual(['put'])
    expect(tripped).toBe(0)
  })

  test('上限を超える書き込みは断り、読み取り専用に切り替える', async () => {
    writes = 30

    await expect(gated('put', false).run({}, null)).rejects.toThrow('上限')

    expect(ran).toEqual([])
    expect(tripped).toBe(1)
    expect(finished).toEqual([{ id: '1', ok: false, itemId: null, detail: '1 時間の書き込みの上限を超えました' }])
  })

  test('失敗の理由は 1 行目だけを残す (続きには本文の字が入る)', async () => {
    const run = async () => {
      throw new ToolError('図が読めないので保存していません\ncircuit: 2 行目: 種類 秘密の本文 は知りません')
    }

    await expect(gated('put', false, run).run({}, null)).rejects.toThrow()

    expect(finished).toEqual([{ id: '1', ok: false, itemId: null, detail: '図が読めないので保存していません' }])
  })

  test('記録できない書き込みはしない', async () => {
    beginFails = true

    await expect(gated('put', false).run({}, null)).rejects.toThrow()
    expect(ran).toEqual([])
  })

  test('ツールの失敗は、言ってよい文言だけを残して投げ直す', async () => {
    const fail = (error: Error) => async () => {
      throw error
    }

    await expect(gated('put', false, fail(new ToolError('見つかりません'))).run({}, null)).rejects.toThrow(
      '見つかりません',
    )
    await expect(gated('get', true, fail(new Error('secret path /x'))).run({}, null)).rejects.toThrow()

    expect(finished).toEqual([{ id: '1', ok: false, itemId: null, detail: '見つかりません' }])
    expect(records.at(-1)).toMatchObject({ ok: false, detail: 'サーバのエラー' })
  })
})
