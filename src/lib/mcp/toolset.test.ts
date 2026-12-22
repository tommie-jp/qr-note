import { describe, expect, test } from 'vitest'
import { bindContext, grantedToolsets, type McpToolset } from './toolset'

const set = (scope: string): McpToolset => ({ scope, instructions: scope, tools: () => [] })
const SETS = [set('calendar'), set('notes')]

describe('grantedToolsets', () => {
  test.each([
    ['calendar', ['calendar']],
    ['calendar notes', ['calendar', 'notes']],
    ['notes', ['notes']],
    ['note', []],
  ])('権限 %s で使えるのは %j', (scope, expected) => {
    expect(grantedToolsets(SETS, scope).map((s) => s.scope)).toEqual(expected)
  })
})

test('bindContext は文脈を結んで、引数だけで呼べるようにする', async () => {
  const [tool] = bindContext(
    [{ name: 'who', title: '', description: '', inputSchema: {}, run: async (_a, ctx: string) => ({ ctx }) }],
    'tommie',
  )
  expect(await tool.run({}, null)).toEqual({ ctx: 'tommie' })
})
