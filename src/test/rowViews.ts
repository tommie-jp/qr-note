// テスト用: 旧い 3 段の表示 (小・中・大) と同じ見た目になる行の描き方 (docs/135 §2)。
// 行のテストは段ごとの見た目を確かめる物が多いので、名前で引けるようにしておく
import type { RowView } from '@/lib/items/itemRowDecor'

export type LegacyRowName = 'compact' | 'medium' | 'card'

const NONE = { img: false, date: false, tags: false, body: false }

export const ROW_VIEW: Readonly<Record<LegacyRowName, RowView>> = {
  compact: { layout: 'list', fields: { ...NONE, img: true }, dateKey: 'updatedAt' },
  medium: { layout: 'list', fields: { ...NONE, img: true, tags: true }, dateKey: 'updatedAt' },
  card: { layout: 'grid', fields: { ...NONE, img: true, tags: true, body: true }, dateKey: 'updatedAt' },
}

// 各段のサムネの寸法の段 (data-row-thumb の値)
export const ROW_SIZE_OF: Readonly<Record<LegacyRowName, string>> = {
  compact: 'sm',
  medium: 'md',
  card: 'lg',
}

// 一覧 (ItemList・TrashList) に渡す view と fields の組。画像表示も受ける
export function legacyListProps(name: LegacyRowName | 'image'): {
  view: 'list' | 'grid' | 'image'
  fields: RowView['fields']
} {
  if (name === 'image') {
    return { view: 'image', fields: ROW_VIEW.compact.fields }
  }
  return { view: ROW_VIEW[name].layout, fields: ROW_VIEW[name].fields }
}
