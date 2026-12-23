import Link from "next/link";
import { DebugConsoleButton } from "@/components/diag/DebugConsoleButton";
import { PerfTestMenuItem } from "@/components/diag/PerfTestMenuItem";
import { HeaderMenu } from "@/components/chrome/HeaderMenu";
import { HeaderQrButton } from "@/components/chrome/HeaderQrButton";
import { PendingMenuLink } from "@/components/chrome/PendingMenuLink";
import { LoginButton } from "@/components/auth/LoginButton";
import { LogoutButton } from "@/components/auth/LogoutButton";
import {
  GithubIcon,
  HistoryIcon,
  ImportIcon,
  InfoIcon,
  KeyIcon,
  LockIcon,
  LogIcon,
  ServerIcon,
  StopwatchIcon,
  TagIcon,
} from "@/components/icons";
import { PasskeyLoginButton } from "@/components/auth/PasskeyLoginButton";
import { ServerClipboardMenuItems } from "@/components/clipboard/ServerClipboardMenuItems";
import { ListPlaceholdersMenuItem } from "@/components/bottombar/ListPlaceholdersMenuItem";
import { PhotoMetaMenuItem } from "@/components/bottombar/PhotoMetaMenuItem";
import { RowTintMenuItem } from "@/components/bottombar/RowTintMenuItem";
import { ScanBeepMenuItem } from "@/components/bottombar/ScanBeepMenuItem";
import { ScrollbarMenuItem } from "@/components/bottombar/ScrollbarMenuItem";
import { TextSizeMenuItem } from "@/components/bottombar/TextSizeMenuItem";
import { HEADER_MENU_ITEM_CLASS } from "@/components/ui";
import { isAdminUser } from "@/lib/auth/admin";
import { isMcpEnabled } from "@/lib/oauth/config";
import { MCP_LOG_PATH, MCP_SETTINGS_PATH } from "@/lib/oauth/paths";
import { isPerfLogEnabled } from "@/lib/perf/perfSwitch";
import { PASSKEY_SETTINGS_PATH } from "@/lib/auth/paths";
import type { PhotoMetaMode } from "@/lib/prefs/photoMeta";
import type { RowTintId } from "@/lib/prefs/rowTint";
import { QR_NOTE_GITHUB_URL } from "@/lib/projectLinks";
import { SECRET_SETTINGS_PATH } from "@/lib/secret/secrets";

interface AppHeaderMenuProps {
  // ヘッダーの帯と同じ地色 (AppHeader.tsx の headerBgClass)
  bgClass: string;
  user: string | null;
  isDemo: boolean;
  rowTintId: RowTintId;
  photoMetaMode: PhotoMetaMode;
  siteUrl: string;
  siteQrDataUrl: string;
  // Claude (MCP) に、まだ見ていない大事な出来事がある (docs/142 §5)
  mcpAlert: boolean;
}

// ヘッダーのハンバーガーメニューに畳んだ項目 (docs/11-アプリ的UIUX計画.md §6)。
// サーバコンポーネントで、ログイン状態・デモによる出し分けはここで組む。
// 開閉と portal はクライアント側の HeaderMenu が持ち、ここは children を渡すだけ。
//
// ログイン手段 (パスワード / パスキー) によらず必ずセッションを持つので
// (docs/18 §11)、ログイン中なら常にログアウトを出してよい
export function AppHeaderMenu({
  bgClass,
  user,
  isDemo,
  rowTintId,
  photoMetaMode,
  siteUrl,
  siteQrDataUrl,
  mcpAlert,
}: AppHeaderMenuProps) {
  return (
    <HeaderMenu bgClass={bgClass} hasAlert={mcpAlert}>
      <HeaderQrButton qrDataUrl={siteQrDataUrl} url={siteUrl} variant="menu" />
      <a
        href={QR_NOTE_GITHUB_URL}
        target="_blank"
        rel="noopener noreferrer"
        className={HEADER_MENU_ITEM_CLASS}
      >
        <GithubIcon />
        GitHub
      </a>
      {/* 外部 API のクレジット/帰属表示 (docs/46-クレジット表記計画.md)。
          Yahoo! は表示が義務。誰に対しても出してよい情報なので、
          ログイン状態・デモに依らず (!isDemo の内側に入れない) 常に出す */}
      <Link href="/about" className={HEADER_MENU_ITEM_CLASS}>
        <InfoIcon />
        クレジット
      </Link>
      {/* 本文の文字サイズ (docs/61-テキストサイズ計画.md)。
          ログイン状態やデモに依らず出す — 読みやすさの設定であって、
          ノートを持っているかとは関係がない (公開ノートにも効く) */}
      <TextSizeMenuItem />
      {/* QR・バーコードを読めたときの音の大きさ (docs/112-スキャン音量計画.md)。
          テキストサイズと同じく端末に覚える好みで、保存先がサーバに無い。
          選択色のように「保存する相手」を要らないので、ログイン状態・
          デモに依らず出す */}
      <ScanBeepMenuItem />
      {/* スクロールバーを出すか (docs/11 §6-8)。端末ごとの見た目の好みなので、
          テキストサイズと同じくログイン状態・デモに依らず出す */}
      <ScrollbarMenuItem />
      {/* 検索一覧で先に並べる空の枠の数 (docs/129 §1)。端末ごとの好みで、
          スクロールバーと同じくログイン状態・デモに依らず出す */}
      <ListPlaceholdersMenuItem />
      {user ? (
        <>
          {/* タグ一覧 (docs/06-タグ計画.md §8)。ヘッダーの帯にはもう置き場所が
              無いので、どの幅でも届くここに入口を置く。設定ではなく
              「探す」ための画面なので、ログイン中の項目の先頭に出す。
              デモでも出す — 読むだけで、タグの窓口 (api/tags) もデモを通す */}
          <Link href="/tags" className={HEADER_MENU_ITEM_CLASS}>
            <TagIcon />
            タグ一覧
          </Link>
          {/* デモでは設定系の導線を出さない (docs/38-デモモード計画.md §4)。
              ログ・パスキー・インポートはいずれもページ/API 側でも
              塞いでいるが、押せない物を見せない */}
          {!isDemo && (
            <>
              {/* サーバ経由のクリップボード (docs/114-サーバクリップボード計画.md)。
                  設定ではなく操作なので、設定の行 (選択色・撮影情報) より上に置く。
                  **ログイン中の非デモだけ**: 保存先がサーバの 1 枠で、デモは共有
                  アカウントなので全員に見えてしまう (API もデモを断る) */}
              <ServerClipboardMenuItems />
              {/* 検索結果で選択中の行の色 (docs/88-選択行の色計画.md)。
                  テキストサイズのすぐ下に置く — どちらも「どう見えるか」
                  の設定で、探す場所は同じであってほしい。
                  **ログイン中の非デモだけ**: 保存先が user_settings なので
                  未ログインでは保存する相手がおらず、デモは共有アカウント
                  なので 1 人が変えると同時に見ている全員の色が変わる */}
              <RowTintMenuItem value={rowTintId} />
              {/* サーバログ (docs/21)。**管理者だけ** (2026-11 の監査 M-5) — サーバの
                  警告 (Prisma のエラーなど) が載るので、ページ側 (requireAdminPage) も
                  同じ判定で 404 に倒す。押せない物は見せない */}
              {isAdminUser(user) && (
                <Link href="/logs" className={HEADER_MENU_ITEM_CLASS}>
                  <LogIcon />
                  ログ
                </Link>
              )}
              {/* 計測テスト (docs/120-計測テスト自動化計画.md)。ログの隣に置く —
                  結果を読むのは /logs?perf=1 で、どちらも診断系。切替はプロセス
                  全体に効くので管理者だけ (切替の口 api/logs/perf も同じ判定) */}
              {isAdminUser(user) && <PerfTestMenuItem running={isPerfLogEnabled()} />}
              {/* サーバー情報 (docs/109-サーバー情報計画.md)。**管理者だけ** —
                  判定は isAdminUser (env ADMIN_USER との一致) の 1 か所で、
                  ページ側 (requireAdminPage) も同じ判定で 404 に倒す。
                  ログの隣に置くのは、どちらも「サーバの様子を見る」診断系だから。
                  収集は DB が重いと数秒かかるので、押した側で「処理中です…」を
                  出す PendingMenuLink にする (docs/109 §2 の注) */}
              {isAdminUser(user) && (
                <PendingMenuLink
                  href="/settings/server"
                  className={HEADER_MENU_ITEM_CLASS}
                >
                  <ServerIcon />
                  サーバー情報
                </PendingMenuLink>
              )}
              {/* QR-Note ベンチマーク (docs/121)。サーバー情報と同じく管理者だけ。
                  開くのは保存した結果を読むだけで速いので、素の Link でよい */}
              {isAdminUser(user) && (
                <Link
                  href="/settings/benchmark"
                  className={HEADER_MENU_ITEM_CLASS}
                >
                  <StopwatchIcon />
                  ベンチマーク
                </Link>
              )}
            </>
          )}
          {/* その場で見る側のログ (docs/30-ブラウザログ計画.md §2)。
              /logs は事後に読むもので、network まで見たいときは
              端末の上に DevTools 相当を出すしかない。デモでも自分の
              セッション内で完結するので残す (docs/38 §8) */}
          <DebugConsoleButton />
          {!isDemo && (
            <>
              {/* パスキーの管理 (docs/29-パスキー計画.md §8)。
                  ここが登録への唯一の導線なので、ログイン中は常に出す */}
              <Link href={PASSKEY_SETTINGS_PATH} className={HEADER_MENU_ITEM_CLASS}>
                <KeyIcon />
                パスキー
              </Link>
              {/* シークレット (部分暗号化) の鍵 (docs/51-部分暗号化計画.md §6)。
                  解錠はノートを開いたときにも促されるが、初回設定と
                  復旧キーの入口はここだけ */}
              <Link href={SECRET_SETTINGS_PATH} className={HEADER_MENU_ITEM_CLASS}>
                <LockIcon size="regular" />
                シークレット
              </Link>
              {/* Claude (MCP) の接続の受付 (docs/138-MCP対応計画.md §3-7)。
                  新しい接続はここで受付を開いた 10 分の間だけ通るので、
                  ここが接続を足すときの入口になる。MCP を開けていなければ出さない */}
              {isMcpEnabled() && (
                <>
                  <Link href={MCP_SETTINGS_PATH} className={HEADER_MENU_ITEM_CLASS}>
                    <KeyIcon />
                    Claude との接続
                  </Link>
                  {/* 接続して来た記録と緊急停止 (docs/142)。印は、新しい接続や
                      不審な出来事をまだ見ていないとき */}
                  <Link href={MCP_LOG_PATH} className={HEADER_MENU_ITEM_CLASS}>
                    <LogIcon />
                    Claude のログ
                    {mcpAlert && <span className="ml-1 text-xs font-bold text-red-600">● 新着</span>}
                  </Link>
                </>
              )}
              {/* 写真の撮影情報 (docs/113-写真の撮影情報削除計画.md §4)。
                  シークレットの直後に置く — どちらも「他人に何が見えるか」の
                  設定で、探す場所は同じであってほしい。
                  **ログイン中の非デモだけ**: デモは共有アカウントなので、
                  1 人が「残す」にすると全員の写真に効く (読む側も常に消す) */}
              <PhotoMetaMenuItem value={photoMetaMode} />
              {/* ノートの持ち出しと取り込み (docs/28-エクスポート計画.md
                  §7)。全件エクスポートと、ZIP / Evernote (.enex) の
                  取り込みを 1 画面にまとめてある — 書き出す場所と戻す
                  場所が同じなら、往復の説明も 1 か所で済む。
                  たまにしか使わないのでメニューの奥でよいが、導線が
                  ここしか無いので出しておく */}
              <Link href="/settings/import" className={HEADER_MENU_ITEM_CLASS}>
                <ImportIcon />
                インポート / エクスポート
              </Link>
              {/* 既存ノートの git 履歴への取り込み (docs/57-ノートgit
                  履歴計画.md §6)。ほぼ一度きりの操作だが、導線が
                  ここしか無いので出しておく (インポートと同じ判断) */}
              {isAdminUser(user) && (
                <Link href="/settings/history" className={HEADER_MENU_ITEM_CLASS}>
                  <HistoryIcon />
                  履歴取り込み
                </Link>
              )}
            </>
          )}
          <LogoutButton variant="menu" />
        </>
      ) : (
        <>
          <PasskeyLoginButton variant="menu" />
          <LoginButton variant="menu" label="パスワードでログイン" />
        </>
      )}
    </HeaderMenu>
  );
}
