import { describe, expect, test, vi } from 'vitest'
import { createRotation, tryInTurn } from './xSourceRotation'

// docs/133-外部メディア表示計画.md §13-3〜13-5
const A = { name: 'a' }
const B = { name: 'b' }
const C = { name: 'c' }
const MIN = 60 * 1000

function names(list: readonly { name: string }[]): string[] {
  return list.map((s) => s.name)
}

describe('createRotation', () => {
  test('照会のたびに始める取得先を 1 つずつずらす', () => {
    const rotation = createRotation([A, B, C], vi.fn())
    expect(names(rotation.order(0))).toEqual(['a', 'b', 'c'])
    expect(names(rotation.order(0))).toEqual(['b', 'c', 'a'])
    expect(names(rotation.order(0))).toEqual(['c', 'a', 'b'])
    expect(names(rotation.order(0))).toEqual(['a', 'b', 'c'])
  })

  test('失敗した取得先は 5 分 → 30 分 → 2 時間 → 6 時間外し、理由をログに残す', () => {
    const log = vi.fn()
    const rotation = createRotation([A, B], log)
    rotation.failed('a', 0, '番号 1、10ms: 503')
    expect(log).toHaveBeenLastCalledWith(
      'X の取得先 a が使えませんでした (番号 1、10ms: 503) → 5 分外します',
    )
    expect(names(rotation.order(4 * MIN))).toEqual(['b'])
    expect(names(rotation.order(5 * MIN))).toContain('a')

    rotation.failed('a', 5 * MIN, 'x')
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('→ 30 分外します'))
    rotation.failed('a', 35 * MIN, 'x')
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('→ 2 時間外します'))
    rotation.failed('a', 155 * MIN, 'x')
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('→ 6 時間外します'))
    rotation.failed('a', 515 * MIN, 'x')
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('→ 6 時間外します'))
  })

  // 同時に飛んでいた照会の失敗が重なっても、一度の不調で外す時間を延ばさない
  test('外し中の失敗は数えず、ログも残さない', () => {
    const log = vi.fn()
    const rotation = createRotation([A, B], log)
    rotation.failed('a', 0, 'x')
    rotation.failed('a', 1000, 'x')
    rotation.failed('a', 2000, 'x')
    expect(log).toHaveBeenCalledTimes(1)
    rotation.failed('a', 5 * MIN, 'x')
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('→ 30 分外します'))
  })

  test('戻ったら 1 行残して回数を 0 に戻す。失敗していなければ何も残さない', () => {
    const log = vi.fn()
    const rotation = createRotation([A, B], log)
    rotation.succeeded('a')
    expect(log).not.toHaveBeenCalled()
    rotation.failed('a', 0, 'x')
    rotation.failed('a', 5 * MIN, 'x')
    rotation.succeeded('a')
    expect(log).toHaveBeenLastCalledWith('X の取得先 a が戻りました')
    rotation.failed('a', 0, 'x')
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining('→ 5 分外します'))
  })

  test('全部が外れているときは、いちばん早く戻る 1 つだけを試す', () => {
    const rotation = createRotation([A, B, C], vi.fn())
    rotation.failed('a', 0, 'x')
    rotation.failed('a', 5 * MIN, 'x') // 35 分まで
    rotation.failed('b', 5 * MIN, 'x') // 10 分まで
    rotation.failed('c', 0, 'x')
    rotation.failed('c', 5 * MIN, 'x') // 35 分まで
    expect(names(rotation.order(6 * MIN))).toEqual(['b'])
  })
})

describe('tryInTurn', () => {
  const clock = () => 0

  test('最初に答えた取得先の結果を返し、成功を伝える', async () => {
    const rotation = createRotation([A, B], vi.fn())
    const run = vi.fn(async (s: { name: string }) => `from ${s.name}`)
    expect(await tryInTurn(rotation, [A, B], '1', run, { now: clock })).toBe('from a')
    expect(run).toHaveBeenCalledTimes(1)
  })

  test('失敗したら次へ回し、失敗した取得先を外す', async () => {
    const log = vi.fn()
    const rotation = createRotation([A, B], log)
    const run = async (s: { name: string }) => {
      if (s.name === 'a') throw new Error('X の窓口が 503 を返した')
      return 'ok'
    }
    expect(await tryInTurn(rotation, [A, B], '7', run, { now: clock })).toBe('ok')
    expect(log).toHaveBeenCalledWith(
      'X の取得先 a が使えませんでした (番号 7、0ms: X の窓口が 503 を返した) → 5 分外します',
    )
    expect(names(rotation.order(0))).not.toContain('a')
  })

  test('時間切れ (AbortError) は「時間切れ」と残す', async () => {
    const log = vi.fn()
    const rotation = createRotation([A], log)
    const run = async () => {
      throw new DOMException('This operation was aborted', 'AbortError')
    }
    await expect(tryInTurn(rotation, [A], '1', run, { now: clock })).rejects.toThrow()
    expect(log).toHaveBeenCalledWith(expect.stringContaining('0ms: 時間切れ)'))
  })

  test('「無い」(null) も次に聞き、全部が「無い」なら null (誰も外さない)', async () => {
    const log = vi.fn()
    const rotation = createRotation([A, B], log)
    const run = vi.fn(async () => null)
    expect(await tryInTurn(rotation, [A, B], '1', run, { now: clock })).toBeNull()
    expect(run).toHaveBeenCalledTimes(2)
    expect(log).not.toHaveBeenCalled()
  })

  // 壊れてどの投稿にも「無い」と答える取得先を、ログに出して外す
  test('後の取得先で取れたら、「無い」と答えた物を失敗として外す', async () => {
    const log = vi.fn()
    const rotation = createRotation([A, B], log)
    const run = async (s: { name: string }) => (s.name === 'a' ? null : 'ok')
    expect(await tryInTurn(rotation, [A, B], '9', run, { now: clock })).toBe('ok')
    expect(log).toHaveBeenCalledWith(
      'X の取得先 a が使えませんでした (番号 9: 投稿が無いと答えた (b では取れた)) → 5 分外します',
    )
  })

  test('「無い」は成功と数えない (外し中の取得先が「戻りました」にならない)', async () => {
    const log = vi.fn()
    const rotation = createRotation([A], log)
    rotation.failed('a', -10 * MIN, 'x')
    log.mockClear()
    await tryInTurn(rotation, [A], '1', async () => null, { now: clock })
    expect(log).not.toHaveBeenCalled()
  })

  test('失敗と「無い」が混ざれば null、全部が失敗なら投げる', async () => {
    const rotation = createRotation([A, B], vi.fn())
    const mixed = async (s: { name: string }) => {
      if (s.name === 'a') throw new Error('down')
      return null
    }
    expect(await tryInTurn(rotation, [A, B], '1', mixed, { now: clock })).toBeNull()
    const allDown = async () => {
      throw new Error('down')
    }
    await expect(tryInTurn(createRotation([A, B], vi.fn()), [A, B], '1', allDown, { now: clock })).rejects.toThrow(
      'X のどの取得先からも取得できませんでした',
    )
  })

  test('打ち切られたら次を叩かず、失敗とも数えない', async () => {
    const log = vi.fn()
    const rotation = createRotation([A, B], log)
    const abort = new AbortController()
    const run = vi.fn(async () => {
      abort.abort()
      throw new DOMException('aborted', 'AbortError')
    })
    await expect(tryInTurn(rotation, [A, B], '1', run, { now: clock, signal: abort.signal })).rejects.toThrow()
    expect(run).toHaveBeenCalledTimes(1)
    expect(log).not.toHaveBeenCalled()
  })
})
