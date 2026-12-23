"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CopyTextButton } from "@/components/CopyTextButton";
import { ConnectionList, type ConnectionView } from "@/components/oauth/ConnectionList";
import { PanelError } from "@/components/oauth/PanelError";
import { useServerState } from "@/components/oauth/useServerState";
import { fetchEnvelope } from "@/lib/api/envelope";
import { refreshRouter } from "@/lib/client/navigation";
import { OAUTH_CONNECTIONS_PATH, OAUTH_WINDOW_PATH } from "@/lib/oauth/paths";

const PRIMARY_BUTTON_CLASS =
  "min-h-11 rounded bg-blue-600 px-4 font-bold text-white hover:bg-blue-700 disabled:opacity-60";
const PLAIN_BUTTON_CLASS =
  "min-h-11 rounded border border-gray-300 px-4 text-gray-700 hover:bg-gray-50 disabled:opacity-60";

interface PanelProps {
  // 受付を閉じる時刻 (サーバが文字列にした物)。閉じていれば null
  openUntil: string | null;
  // いまの接続
  connections: readonly ConnectionView[];
  // Claude に登録する URL (秘密の鍵つき)
  url: string;
}

// 接続の受付を開く / 閉じると、いまの接続を切る (docs/138-MCP対応計画.md §3-7)。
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
      {/* 接続があるときは下の「すべての接続を切る」が URL の作り直しを兼ねる。
          無いときもここから作り直せる (足す前に URL が漏れた場合) */}
      <UrlSection
        url={panel.url}
        isBusy={panel.isBusy}
        onRenew={panel.connections.length === 0 ? panel.renewUrl : null}
      />
      <ConnectionList
        connections={panel.connections}
        isBusy={panel.isBusy}
        onRevoke={panel.revokeOne}
        onRevokeAll={panel.revokeAll}
      />
      {panel.error !== null && <PanelError message={panel.error} />}
      {panel.notice !== null && <p className="text-sm text-gray-700">{panel.notice}</p>}
    </div>
  );
}

const CUT_QUESTION =
  "Claude との接続をすべて切りますか? 接続の URL も作り直すので、もう一度使うには Claude でコネクタを足し直します。";
const RENEW_QUESTION =
  "接続の URL を作り直しますか? いまの URL は使えなくなるので、Claude に登録済みならコネクタを足し直します。";

// 確かめてから全部切り、作り直された URL を返す。やめたら null
async function cutAllConnections(question: string): Promise<string | null> {
  if (!window.confirm(question)) {
    return null;
  }
  const data = await fetchEnvelope<{ url?: unknown }>(OAUTH_CONNECTIONS_PATH, { method: "DELETE" });
  if (typeof data?.url !== "string") {
    throw new Error("接続の URL を作り直せませんでした。画面を開き直してください");
  }
  return data.url;
}

// 接続を 1 つ切る。やめたら false
async function cutOneConnection(connection: ConnectionView): Promise<boolean> {
  if (!window.confirm(`「${connection.clientName}」の接続を切りますか?`)) {
    return false;
  }
  await fetchEnvelope(`${OAUTH_CONNECTIONS_PATH}/${connection.grantId}`, { method: "DELETE" });
  return true;
}

// 失敗を文言にして出し、操作の間は釦を止める
function useBusyAction() {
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

  return { isBusy, error, notice, setNotice, run };
}

// 状態と操作
function useConnectWindow(initial: PanelProps) {
  const router = useRouter();
  // 緊急停止は別の部品の操作で受付を閉じる。描き直しで届いた値に合わせる
  const [openUntil, setOpenUntil] = useServerState(initial.openUntil);
  const [connections, setConnections] = useServerState(initial.connections);
  const [url, setUrl] = useServerState(initial.url);
  const { isBusy, error, notice, setNotice, run } = useBusyAction();

  const openWindow = () =>
    run(async () => {
      const data = await fetchEnvelope<{ openUntil?: unknown }>(OAUTH_WINDOW_PATH, { method: "POST" });
      if (typeof data?.openUntil !== "string") {
        throw new Error("受付を開けませんでした");
      }
      setOpenUntil(data.openUntil);
      // 同じ画面の記録にも出す。サーバの値を今の値に合わせておくと、次に変わったとき気づける
      refreshRouter(router);
    });

  const closeWindow = () =>
    run(async () => {
      await fetchEnvelope(OAUTH_WINDOW_PATH, { method: "DELETE" });
      setOpenUntil(null);
      refreshRouter(router);
    });

  // 「切る」と「URL を作り直す」は同じ口。聞き方と知らせだけが違う
  const cut = (question: string, done: string) =>
    run(async () => {
      const nextUrl = await cutAllConnections(question);
      if (nextUrl === null) {
        return;
      }
      setUrl(nextUrl);
      setOpenUntil(null);
      setConnections([]);
      setNotice(done);
      refreshRouter(router);
    });
  const revokeOne = (connection: ConnectionView) =>
    run(async () => {
      if (await cutOneConnection(connection)) {
        setConnections((all) => all.filter((one) => one.grantId !== connection.grantId));
        setNotice("接続を切りました。");
        refreshRouter(router);
      }
    });
  const revokeAll = () => cut(CUT_QUESTION, "接続をすべて切り、URL を作り直しました。");
  const renewUrl = () => cut(RENEW_QUESTION, "URL を作り直しました。");

  return { openUntil, connections, url, isBusy, error, notice, openWindow, closeWindow, revokeOne, revokeAll, renewUrl };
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

function UrlSection({
  url,
  isBusy,
  onRenew,
}: {
  url: string;
  isBusy: boolean;
  onRenew: (() => void) | null;
}) {
  return (
    <section className="space-y-2">
      <h2 className="font-bold">接続の URL</h2>
      <div className="flex items-start gap-2">
        <span className="min-w-0 font-mono text-sm break-all">{url}</span>
        <CopyTextButton text={url} subject="接続の URL" />
      </div>
      <p className="text-sm text-gray-600">
        この URL は合言葉を含みます。人に教えないでください。接続をすべて切ると、URL も作り直します。
      </p>
      {onRenew !== null && (
        <button type="button" onClick={onRenew} disabled={isBusy} className={PLAIN_BUTTON_CLASS}>
          URL を作り直す
        </button>
      )}
    </section>
  );
}
