import { describe, expect, test } from 'vitest'
import {
  IDLE_VIEW_SWITCH,
  beginViewSwitch,
  endViewSwitch,
  settleViewSwitch,
  shownViewMode,
} from './pendingViewMode'
import { DEFAULT_LAYOUT_FIELDS, toggleRowField, type ListDisplay } from './listDisplay'

const list: ListDisplay = { view: 'list', fields: DEFAULT_LAYOUT_FIELDS }
const grid: ListDisplay = { view: 'grid', fields: DEFAULT_LAYOUT_FIELDS }
const image: ListDisplay = { view: 'image', fields: DEFAULT_LAYOUT_FIELDS }
const listWithTags: ListDisplay = {
  view: 'list',
  fields: toggleRowField(DEFAULT_LAYOUT_FIELDS, 'list', 'tags'),
}

describe('表示モードの切替 (押した瞬間に見せる。docs/118 §10 案 B)', () => {
  test('押すと送った先をその場で見せる', () => {
    const state = beginViewSwitch(IDLE_VIEW_SWITCH, grid)

    expect(shownViewMode(state, list)).toBe(grid)
  })

  test('保存が通っても、サーバの描き直しが届くまで送った先を見せ続ける', () => {
    const saved = endViewSwitch(beginViewSwitch(IDLE_VIEW_SWITCH, grid), true)

    expect(shownViewMode(saved, list)).toBe(grid)
  })

  test('描き直しが送った先に追いついたら片付ける', () => {
    const saved = endViewSwitch(beginViewSwitch(IDLE_VIEW_SWITCH, grid), true)

    expect(settleViewSwitch(saved, grid)).toBe(IDLE_VIEW_SWITCH)
  })

  test('保存が失敗して待ちが無くなったら、元のモード (サーバの値) へ戻す', () => {
    const failed = endViewSwitch(beginViewSwitch(IDLE_VIEW_SWITCH, grid), false)

    expect(shownViewMode(failed, list)).toBe(list)
  })

  test('続けて押したとき、途中の描き直し (1 回目の結果) では片付けない', () => {
    const twice = beginViewSwitch(beginViewSwitch(IDLE_VIEW_SWITCH, listWithTags), grid)
    const firstSaved = endViewSwitch(twice, true)

    const afterFirstRender = settleViewSwitch(firstSaved, listWithTags)

    expect(shownViewMode(afterFirstRender, listWithTags)).toBe(grid)
  })

  test('続けて押した途中で 1 本失敗しても、残りの返事待ちがあれば送った先を持つ', () => {
    const twice = beginViewSwitch(beginViewSwitch(IDLE_VIEW_SWITCH, listWithTags), grid)

    expect(shownViewMode(endViewSwitch(twice, false), list)).toBe(grid)
  })

  // サーバの描き直しは cookie から作り直した別の物が届く
  test('追いついたかは中身で見る (同じ組の別の物でも片付ける)', () => {
    const saved = endViewSwitch(beginViewSwitch(IDLE_VIEW_SWITCH, listWithTags), true)
    const fromServer: ListDisplay = {
      view: 'list',
      fields: { ...DEFAULT_LAYOUT_FIELDS, list: { ...listWithTags.fields.list } },
    }

    expect(settleViewSwitch(saved, fromServer)).toBe(IDLE_VIEW_SWITCH)
  })

  test('項目だけ違えば追いついていない', () => {
    const saved = endViewSwitch(beginViewSwitch(IDLE_VIEW_SWITCH, listWithTags), true)

    expect(settleViewSwitch(saved, list)).toBe(saved)
  })

  test('何も押していなければサーバの値を見せる', () => {
    expect(shownViewMode(IDLE_VIEW_SWITCH, image)).toBe(image)
  })
})
