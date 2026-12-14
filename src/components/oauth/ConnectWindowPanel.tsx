"use client";

import Link from "next/link";
import { useState } from "react";
import { fetchEnvelope } from "@/lib/api/envelope";
import { LOGIN_PATH } from "@/lib/auth/loginRedirect";
import { MCP_SETTINGS_PATH, OAUTH_CONNECTIONS_PATH, OAUTH_WINDOW_PATH } from "@/lib/oauth/paths";

const PRIMARY_BUTTON_CLASS =
  "min-h-11 rounded bg-blue-600 px-4 font-bold text-white hover:bg-blue-700 disabled:opacity-60";
const PLAIN_BUTTON_CLASS =
  "min-h-11 rounded border border-gray-300 px-4 text-gray-700 hover:bg-gray-50 disabled:opacity-60";
const DANGER_BUTTON_CLASS =
  "min-h-11 rounded border border-red-300 px-4 text-red-700 hover:bg-red-50 disabled:opacity-60";

interface PanelProps {
  // 受付を閉じる時刻 (サーバが文字列にした物)。閉じていれば null
  openUntil: string | null;
  // いまの接続の数
  connections: number;
}

// 接続の受付を開く / 閉じると、いまの接続を全部切る (docs/138-MCP対応計画.md §3-7)。
//
// 受付を開くのは「ログインし直して 10 分以内」だけ通る (api/oauth/window)。断られた
// 文言にはログインし直す導線を添える (components/auth/PasskeyManager.tsx と同じ)
export function ConnectWindowPanel(props: PanelProps) {
  const panel = useConnectWindow(props);
  return (
    <div className="space-y-6">
      <WindowSection
        openUntil={panel.openUntil}
        isBusy={panel.isBusy}
        onOpen={panel.openWindow}
        onClose={panel.closeWindow}
      />
      <ConnectionsSection
        connections={panel.connections}
        isBusy={panel.isBusy}
        onRevokeAll={panel.revokeAll}
      />
      {panel.error !== null && <PanelError message={panel.error} />}
      {panel.notice !== null && <p className="text-sm text-gray-700">{panel.notice}</p>}
    </div>
  );
}

// 状態と 3 つの操作。操作の間は釦を止め、失敗は文言にして出す
function useConnectWindow({ openUntil: initialOpenUntil, connections: initialConnections }: PanelProps) {
  const [openUntil, setOpenUntil] = useState(initialOpenUntil);
  const [connections, setConnections] = useState(initialConnections);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setIsBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作に失敗しました");
    } finally {
      setIsBusy(false);
    }
  }

  const openWindow = () =>
    run(async () => {
      const data = await fetchEnvelope<{ openUntil?: unknown }>(OAUTH_WINDOW_PATH, { method: "POST" });
      if (typeof data?.openUntil !== "string") {
        throw new Error("受付を開けませんでした");
      }
      setOpenUntil(data.openUntil);
    });

  const closeWindow = () =>
    run(async () => {
      await fetchEnvelope(OAUTH_WINDOW_PATH, { method: "DELETE" });
      setOpenUntil(null);
    });

  const revokeAll = () =>
    run(async () => {
      if (!window.confirm("Claude との接続をすべて切りますか? もう一度使うには、接続をやり直します。")) {
        return;
      }
      await fetchEnvelope(OAUTH_CONNECTIONS_PATH, { method: "DELETE" });
      setOpenUntil(null);
      setConnections(0);
      setNotice("接続をすべて切りました。");
    });

  return { openUntil, connections, isBusy, error, notice, openWindow, closeWindow, revokeAll };
}

function WindowSection({
  openUntil,
  isBusy,
  onOpen,
  onClose,
}: {
  openUntil: string | null;
  isBusy: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const isOpen = openUntil !== null;
  return (
    <section className="space-y-3">
      <h2 className="font-bold">接続の受付</h2>
      <p className="text-gray-700">
        {isOpen
          ? `受付を開いています (${openUntil} まで)。「許可する」を 1 回押すと閉じます。`
          : "受付は閉じています。新しい接続は通りません。"}
      </p>
      <div className="flex gap-3">
        {/* 開いている間は延ばせない (lib/oauth/connectWindowStore.ts)。延ばしたいときは
            閉じて開き直し、Claude で接続を足すところからやり直す */}
        {isOpen ? (
          <button type="button" onClick={onClose} disabled={isBusy} className={PLAIN_BUTTON_CLASS}>
            受付を閉じる
          </button>
        ) : (
          <button type="button" onClick={onOpen} disabled={isBusy} className={PRIMARY_BUTTON_CLASS}>
            受付を開く (10 分)
          </button>
        )}
      </div>
    </section>
  );
}

function ConnectionsSection({
  connections,
  isBusy,
  onRevokeAll,
}: {
  connections: number;
  isBusy: boolean;
  onRevokeAll: () => void;
}) {
  return (
    <section className="space-y-3">
      <h2 className="font-bold">いまの接続</h2>
      <p className="text-gray-700">
        {connections === 0 ? "接続はありません。" : `${connections} 件の接続があります。`}
      </p>
      {connections > 0 && (
        <button type="button" onClick={onRevokeAll} disabled={isBusy} className={DANGER_BUTTON_CLASS}>
          すべての接続を切る
        </button>
      )}
    </section>
  );
}

// 「ログインし直して 10 分以内」で断られたときは、ログインし直す導線を添える。
// ログイン後はこの画面へ戻る (next)
function PanelError({ message }: { message: string }) {
  const reloginHref = `${LOGIN_PATH}?next=${encodeURIComponent(MCP_SETTINGS_PATH)}`;
  return (
    <p className="text-red-600">
      {message}
      {message.includes("ログインし直") && (
        <>
          {" "}
          <Link href={reloginHref} className="underline">
            ログインし直す
          </Link>
        </>
      )}
    </p>
  );
}
