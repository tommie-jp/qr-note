import { describe, expect, test, vi } from 'vitest'
import { handleMessage, negotiateVersion, type ServerInfo } from './protocol'
import { ToolError, type McpTool } from './types'

const INFO: ServerInfo = { name: 'test', title: 'テスト', version: '1.0.0', instructions: '使い方' }

const echo: McpTool<{ who: string }> = {
  name: 'echo',
  title: 'こだま',
  description: '引数を返す',
  inputSchema: { type: 'object' },
  annotations: { readOnlyHint: true },
  run: async (args, ctx) => ({ args, who: ctx.who }),
}

const failing: McpTool<{ who: string }> = {
  name: 'fail',
  title: '失敗',
  description: '失敗する',
  inputSchema: { type: 'object' },
  run: async () => {
    throw new ToolError('日付が読めません')
  },
}

const TOOLS = [echo, failing]
const CTX = { who: 'tommie' }

function call(message: unknown) {
  return handleMessage(message, TOOLS, INFO, CTX)
}

describe('handleMessage', () => {
  test('initialize は相手の版で答え、ツールを持つと名乗る', async () => {
    const response = await call({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude' } },
    })
    expect(response).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'test', title: 'テスト', version: '1.0.0' },
        instructions: '使い方',
      },
    })
  })

  test('知らない版を求められたら新しい版で答える', () => {
    expect(negotiateVersion('1999-01-01')).toBe('2025-11-25')
    expect(negotiateVersion(undefined)).toBe('2025-11-25')
  })

  test('通知には返事をしない', async () => {
    expect(await call({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()
  })

  test('ping は空の結果', async () => {
    expect(await call({ jsonrpc: '2.0', id: 'a', method: 'ping' })).toEqual({ jsonrpc: '2.0', id: 'a', result: {} })
  })

  test('tools/list はツールの名前・説明・入力の形を返す', async () => {
    const response = await call({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    expect(response?.result).toEqual({
      tools: [
        {
          name: 'echo',
          title: 'こだま',
          description: '引数を返す',
          inputSchema: { type: 'object' },
          annotations: { readOnlyHint: true },
        },
        { name: 'fail', title: '失敗', description: '失敗する', inputSchema: { type: 'object' } },
      ],
    })
  })

  test('tools/call は結果を text と structuredContent で返す', async () => {
    const response = await call({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'echo', arguments: { a: 1 } },
    })
    const expected = { args: { a: 1 }, who: 'tommie' }
    expect(response?.result).toEqual({
      content: [{ type: 'text', text: JSON.stringify(expected) }],
      structuredContent: expected,
      isError: false,
    })
  })

  test('ツールの ToolError は isError: true の結果にする', async () => {
    const response = await call({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'fail' } })
    expect(response?.result).toEqual({
      content: [{ type: 'text', text: '日付が読めません' }],
      isError: true,
    })
  })

  test('それ以外の例外は中身を見せずに JSON-RPC のエラーにする', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken: McpTool<{ who: string }> = { ...echo, name: 'broken', run: async () => { throw new Error('DB の秘密') } }
    const response = await handleMessage(
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'broken' } },
      [broken],
      INFO,
      CTX,
    )
    expect(response?.error?.code).toBe(-32603)
    expect(JSON.stringify(response)).not.toContain('DB の秘密')
    spy.mockRestore()
  })

  test.each([
    ['知らないツール', { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'nope' } }, -32602],
    ['arguments が配列', { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'echo', arguments: [] } }, -32602],
    ['知らない手続き', { jsonrpc: '2.0', id: 8, method: 'resources/list' }, -32601],
    ['jsonrpc が無い', { id: 9, method: 'ping' }, -32600],
    ['id がオブジェクト', { jsonrpc: '2.0', id: {}, method: 'ping' }, -32600],
  ])('%s はエラー %d', async (_label, message, code) => {
    expect((await call(message))?.error?.code).toBe(code)
  })

  test('こちらが出していない要求への返事は捨てる', async () => {
    expect(await call({ jsonrpc: '2.0', id: 10, result: {} })).toBeNull()
  })
})
