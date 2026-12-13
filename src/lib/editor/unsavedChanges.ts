// 未保存の変更があるかを、編集フォームの外から尋ねる口。
//
// ふだんの離脱 (リロード・タブを閉じる) は UnsavedGuard の beforeunload が
// 引き止める。ところが **iOS の Safari (ホーム画面の PWA も) は beforeunload の
// 確認を出さない** ので、ヘッダーの再読み込み釦 (chrome/ReloadButton.tsx) は
// 押す前に自分で確かめる必要がある。判定の正本は UnsavedGuard が持ち
// (保存済みの内容との比較)、ここには「尋ねる関数」を登録してもらうだけにする
// — 比較のやり方を 2 か所に書き分けない。

type UnsavedCheck = () => boolean

const checks = new Set<UnsavedCheck>()

// 判定を登録する。返す関数で登録を外す (アンマウント時に呼ぶ)
export function registerUnsavedCheck(check: UnsavedCheck): () => void {
  checks.add(check)
  return () => {
    checks.delete(check)
  }
}

// 登録された判定のどれか 1 つでも「未保存あり」と答えれば true
export function hasUnsavedChanges(): boolean {
  return [...checks].some((check) => check())
}
