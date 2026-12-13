"use client";

import { ReloadIcon } from "@/components/icons";
import { hasUnsavedChanges } from "@/lib/editor/unsavedChanges";

// ヘッダーの再読み込み釦 (↻)。**ホーム画面から開いた PWA (standalone) でだけ出す。**
//
// standalone には URL バーも更新ボタンも無く、ページを読み直す手段が無かった。
// 配布の後に新しい版へ切り替えたいときも、アプリを強制終了して開き直すしか
// なかった。ブラウザで開いているときは更新ボタンがあるので出さない —
// 1 行に固定したヘッダーの帯 (AppHeader の器の注) の幅を食わないため。
//
// 出し分けは CSS (standalone: バリアント、globals.css) でやる。JS で
// display-mode を読むとサーバ描画では分からず、マウント後に釦が湧いて帯が
// ずれる。CSS なら最初の描画から正しい形で出る。
//
// 読み直しは location.reload()。Service Worker はページ (navigate) をネット
// 優先で返す (public/sw.js の handleNavigation) ので、配布の後なら新しい版の
// HTML が届く。圏外なら SW がオフライン画面へ倒す。
//
// 置き場所は ◀ ▶ (HistoryNav) の右 — ブラウザの戻る・進む・更新と同じ並び。
// ロゴ (HomeLink) を押したら読み直す案は採らない: ロゴは「ホームへ戻る」として
// 使われていて、そこに別の働きを重ねると、どちらを期待して押したのか分からなくなる。
//
// クラスは HistoryNav の釦に揃える (min-h-11 のタップ目標・-my-1.5 で帯の高さから外す)
export function ReloadButton() {
  const onClick = () => {
    // iOS の Safari は beforeunload の確認を出さない (UnsavedGuard が効かない)。
    // 書きかけのノートを黙って捨てないよう、ここで先に尋ねる
    if (
      hasUnsavedChanges() &&
      !window.confirm("保存していない変更があります。再読み込みすると失われます。再読み込みしますか？")
    ) {
      return;
    }
    window.location.reload();
  };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="再読み込み"
      title="再読み込み"
      className="-mx-1 -my-1.5 hidden min-h-11 shrink-0 items-center justify-center self-center rounded px-1.5 text-sky-600 transition-colors active:bg-sky-100 standalone:flex lg:my-0 lg:min-h-0"
    >
      <ReloadIcon />
    </button>
  );
}
