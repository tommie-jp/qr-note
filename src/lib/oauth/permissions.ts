// 同意の画面に出す「許す内容」(docs/138 §3-2)。渡す権限 (scope) で変わる。純関数
import { CALENDAR_SCOPE, NOTES_SCOPE } from './metadata'

export interface Permissions {
  // 何を読み書きするか (「予定」「ノート」「予定とノート」)
  readonly target: string
  readonly lines: readonly string[]
}

const CALENDAR_LINES = [
  '#予定 の付いたノート (予定) の一覧と中身を読む',
  '予定を足す・題名や日時を変える・済みにする',
  '予定をゴミ箱へ移す (ゴミ箱から戻せます)',
]

const NOTES_LINES = [
  'すべてのノートを探して読む (暗号化した部分は伏せます)',
  'ノートを作る・末尾に書き足す・一部を書き換える (書き換える前の本文は履歴に残ります)',
  'ノートのツールには、削除と公開の切り替えはありません',
]

export function permissionsOf(scope: string): Permissions {
  const granted = new Set(scope.split(' '))
  const calendar = granted.has(CALENDAR_SCOPE)
  const notes = granted.has(NOTES_SCOPE)
  return {
    target: [calendar ? '予定' : null, notes ? 'ノート' : null].filter((name) => name !== null).join('と'),
    lines: [
      ...(calendar ? CALENDAR_LINES : []),
      ...(notes ? NOTES_LINES : ['予定でないノートには触れません']),
    ],
  }
}
