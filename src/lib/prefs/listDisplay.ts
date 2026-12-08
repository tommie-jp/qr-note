// 一覧の表示 = レイアウト (viewMode.ts) + 行に出す項目 (docs/134 §1)。
//
// 項目はタイトルを除く 4 つ。タイトルは常に出す (タイトルの無いノートは
// #番号などで代わりに出す。lib/items/itemRowDecor.ts の rowTitle)。
//
//   img  … 右端のサムネ (画像・回路図・ノート全体の縮小)
//   date … 日付。並び順が作成日順なら作成日、それ以外は更新日 (rowDateKey)
//   tags … タグの行
//   body … 本文の抜粋 (リスト 2 行・グリッド 3 行)
//
// **項目はレイアウトごとに覚える** (docs/134 §1)。リストは密に、グリッドは
// 本文まで、という使い分けが普通で、共通にすると切り替えるたびにチェックを
// 直すことになる。画像表示は行を持たないので項目を持たない。
//
// cookie は viewMode と同じく端末ごとの好み (URL に載せない理由は viewMode.ts)。
// 形は `list:img.tags|grid:img.tags.body`。cookie の値に使えない , ; 空白を
// 避けて | : . で区切る

import type { Sort } from '../validation'
import {
  isLegacyViewMode,
  parseViewMode,
  type RowLayout,
  type ViewMode,
} from './viewMode'

export type RowField = 'img' | 'date' | 'tags' | 'body'

// メニューの上から下の並び
export const ROW_FIELDS: readonly RowField[] = ['img', 'date', 'tags', 'body']

export type RowFields = Readonly<Record<RowField, boolean>>

export type LayoutFields = Readonly<Record<RowLayout, RowFields>>

// 一覧の表示の組。cookie 2 つ (view・fields) から読み、まとめて受け渡す
export interface ListDisplay {
  readonly view: ViewMode
  readonly fields: LayoutFields
}

export const ROW_FIELDS_COOKIE = 'fields'

const ROW_LAYOUTS: readonly RowLayout[] = ['list', 'grid']

function fieldsOf(...on: RowField[]): RowFields {
  return {
    img: on.includes('img'),
    date: on.includes('date'),
    tags: on.includes('tags'),
    body: on.includes('body'),
  }
}

// 既定。旧い 小 (リスト + 画像) と 大 (グリッド + 画像・タグ・本文) と
// 同じ見た目にして、cookie の無い端末の画面を変えない
export const DEFAULT_LAYOUT_FIELDS: LayoutFields = {
  list: fieldsOf('img'),
  grid: fieldsOf('img', 'tags', 'body'),
}

// 旧い 中 (medium) = リスト + 画像・タグ。旧い 小・大 は既定と同じ
const MEDIUM_LIST_FIELDS = fieldsOf('img', 'tags')

export const DEFAULT_LIST_DISPLAY: ListDisplay = {
  view: 'list',
  fields: DEFAULT_LAYOUT_FIELDS,
}

export function serializeLayoutFields(fields: LayoutFields): string {
  return ROW_LAYOUTS.map(
    (layout) => `${layout}:${ROW_FIELDS.filter((field) => fields[layout][field]).join('.')}`,
  ).join('|')
}

function parseFieldList(text: string): RowFields | null {
  if (text === '') {
    return fieldsOf()
  }
  const names = text.split('.')
  if (!names.every((name) => ROW_FIELDS.includes(name as RowField))) {
    return null
  }
  return fieldsOf(...(names as RowField[]))
}

// 厳しく読む。形が少しでも違えば null (送られてきた値を断る口が使う)
export function parseLayoutFieldsStrict(value: unknown): LayoutFields | null {
  if (typeof value !== 'string') {
    return null
  }
  const parts = value.split('|')
  if (parts.length !== ROW_LAYOUTS.length) {
    return null
  }
  const parsed: Partial<Record<RowLayout, RowFields>> = {}
  for (const part of parts) {
    const [layout, list, ...rest] = part.split(':')
    if (rest.length > 0 || list === undefined || !ROW_LAYOUTS.includes(layout as RowLayout)) {
      return null
    }
    const fields = parseFieldList(list)
    if (fields === null || parsed[layout as RowLayout] !== undefined) {
      return null
    }
    parsed[layout as RowLayout] = fields
  }
  return { list: parsed.list ?? DEFAULT_LAYOUT_FIELDS.list, grid: parsed.grid ?? DEFAULT_LAYOUT_FIELDS.grid }
}

// cookie 2 つから表示の組を読む。fields が無い・壊れているときは既定に
// 寄せ、旧い view が 中 (medium) ならリストにタグを足す — 中を使っていた
// 端末が、この変更の後もタグの出た一覧を見られるように (docs/134 §2)
export function readListDisplay(viewCookie: unknown, fieldsCookie: unknown): ListDisplay {
  const view = parseViewMode(viewCookie)
  const fields = parseLayoutFieldsStrict(fieldsCookie)
  if (fields !== null) {
    return { view, fields }
  }
  const legacyMedium = isLegacyViewMode(viewCookie) && viewCookie === 'medium'
  return {
    view,
    fields: legacyMedium
      ? { ...DEFAULT_LAYOUT_FIELDS, list: MEDIUM_LIST_FIELDS }
      : DEFAULT_LAYOUT_FIELDS,
  }
}

// 行を描くレイアウト。画像表示でも選択モードや 0 件の案内は行で描くので、
// そのときはリストに畳む
export function rowLayoutOf(view: ViewMode): RowLayout {
  return view === 'grid' ? 'grid' : 'list'
}

// いまのレイアウトで行に出す項目
export function shownRowFields(display: ListDisplay): RowFields {
  return display.fields[rowLayoutOf(display.view)]
}

// 1 つの項目を入れ切りした新しい組 (元の組は変えない)
export function toggleRowField(
  fields: LayoutFields,
  layout: RowLayout,
  field: RowField,
): LayoutFields {
  return { ...fields, [layout]: { ...fields[layout], [field]: !fields[layout][field] } }
}

export function sameListDisplay(a: ListDisplay, b: ListDisplay): boolean {
  return a.view === b.view && serializeLayoutFields(a.fields) === serializeLayoutFields(b.fields)
}

// 日付に出す列。作成日順 (registered / registeredDesc) なら作成日、それ以外
// (更新・アクセス・題名) は更新日。並べた順と見える日付が食い違わないように
export type RowDateKey = 'createdAt' | 'updatedAt'

export function rowDateKey(sort: Sort | string): RowDateKey {
  return sort.startsWith('registered') ? 'createdAt' : 'updatedAt'
}

// cookie の寿命は viewMode と同じ (1 年)
export { VIEW_MODE_COOKIE_MAX_AGE as ROW_FIELDS_COOKIE_MAX_AGE } from './viewMode'
