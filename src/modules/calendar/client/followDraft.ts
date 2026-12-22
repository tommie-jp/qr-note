// 予定のフォームを開いている間に、本文が変わったときの下書き (docs/140 §4-3)。
//
// 下書きは開いた時の値なので、そのまま保存すると、よそ (別の端末・付ける時の読み直し) で
// 直した分が黙って戻る。触っていない欄は新しい値にし、直した欄は残す
import type { Draft } from './EventFormFields'

const isSame = (a: Draft[keyof Draft], b: Draft[keyof Draft]): boolean =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((value, index) => value === b[index])
    : a === b

// base: draft を作った時の値 / next: いまの本文から作った値
export function followDraft(draft: Draft, base: Draft, next: Draft): Draft {
  const pick = <K extends keyof Draft>(key: K): Draft[K] => (isSame(draft[key], base[key]) ? next[key] : draft[key])
  return {
    title: pick('title'),
    date: pick('date'),
    allDay: pick('allDay'),
    start: pick('start'),
    end: pick('end'),
    priority: pick('priority'),
    tags: pick('tags'),
  }
}
