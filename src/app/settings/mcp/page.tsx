import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ConnectWindowPanel } from "@/components/oauth/ConnectWindowPanel";
import { McpControlPanel } from "@/components/oauth/McpControlPanel";
import { McpEventList } from "@/components/oauth/McpEventList";
import { ACTION_LINK_CLASS } from "@/components/ui";
import { requireSettingsPage } from "@/lib/auth/pageGuard";
import { formatJstDateTime } from "@/lib/datetime";
import { loadConnections, tryLoadMcpEvents } from "@/lib/mcp/audit/view";
import { readMcpControl } from "@/lib/mcp/control/state";
import { connectWindowUntil } from "@/lib/oauth/connectWindowStore";
import { isMcpEnabled } from "@/lib/oauth/config";
import { MCP_LOG_PATH } from "@/lib/oauth/paths";
import { mcpResourceUrlOf } from "@/lib/oauth/urlKeyStore";

export const metadata: Metadata = {
  title: "Claude との接続",
};

const RECENT_EVENTS = 5;

// Claude (MCP) の接続の受付を開く画面 (docs/138-MCP対応計画.md §3-7)。
// 緊急停止と、直近の記録もここに出す (docs/142)。
//
// 新しい接続は、ここで受付を開いた 10 分の間だけ通る (lib/oauth/connectWindow.ts)。
// デモ・MCP_ENABLED でないときは 404 (同意の画面と同じ)
export default async function McpSettingsPage() {
  const user = await requireSettingsPage();
  if (!isMcpEnabled()) {
    notFound();
  }
  const [until, connections, url, control, recent] = await Promise.all([
    connectWindowUntil(user),
    loadConnections(user),
    mcpResourceUrlOf(user),
    readMcpControl(user),
    tryLoadMcpEvents(user, { filter: "all", page: 1, pageSize: RECENT_EVENTS }),
  ]);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-lg font-bold">Claude との接続</h1>
        <p className="text-gray-600">
          Claude (claude.ai・スマホの Claude アプリ) から、予定とノートを見る・足す・書き換えることができます。
          回路図などの図もノートに書き込めます。
          新しい接続は、下で受付を開いてから 10 分の間だけ通ります。
        </p>
      </div>
      <McpControlPanel stopped={control.stopped} readOnly={control.readOnly} />
      <ol className="list-decimal space-y-1 pl-5 text-gray-700">
        <li>下の「受付を開く」を押す。</li>
        <li>下の「接続の URL」をコピーし、Claude の設定のコネクタの画面でカスタムコネクタを足す。</li>
        <li>Claude で「接続」を押し、開いた QR ノートの画面で「許可する」を押す。</li>
      </ol>
      {/* 日時はここで文字列にしてから降ろす (サーバとブラウザで書式がずれないように) */}
      <ConnectWindowPanel
        openUntil={until === null ? null : formatJstDateTime(until)}
        connections={connections}
        url={url}
      />
      <section className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h2 className="font-bold">最近のログ</h2>
          <Link href={MCP_LOG_PATH} className={ACTION_LINK_CLASS}>
            すべて見る
          </Link>
        </div>
        <McpEventList events={recent?.events ?? null} />
      </section>
    </div>
  );
}
