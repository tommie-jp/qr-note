import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MarkMcpSeen } from "@/components/oauth/MarkMcpSeen";
import { McpControlPanel } from "@/components/oauth/McpControlPanel";
import { McpEventList } from "@/components/oauth/McpEventList";
import { ACTION_LINK_CLASS } from "@/components/ui";
import { requireSettingsPage } from "@/lib/auth/pageGuard";
import { logFilterOf, MCP_LOG_FILTERS, type McpLogFilter } from "@/lib/mcp/audit/events";
import { hasMcpAlert, tryLoadMcpEvents } from "@/lib/mcp/audit/view";
import { readMcpControl } from "@/lib/mcp/control/state";
import { isMcpEnabled } from "@/lib/oauth/config";
import { MCP_LOG_PATH, MCP_SETTINGS_PATH } from "@/lib/oauth/paths";

export const metadata: Metadata = {
  title: "Claude のログ",
};

const MAX_PAGE = 1000;

const pageOf = (value: string | undefined): number => {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1;
};

const hrefOf = (filter: McpLogFilter, page: number): string => `${MCP_LOG_PATH}?show=${filter}&page=${page}`;

function LogTabs({ filter }: { filter: McpLogFilter }) {
  return (
    <nav className="flex gap-2">
      {Object.entries(MCP_LOG_FILTERS).map(([value, label]) => (
        <Link
          key={value}
          href={hrefOf(value as McpLogFilter, 1)}
          aria-current={value === filter ? "page" : undefined}
          className={`${ACTION_LINK_CLASS} ${value === filter ? "font-bold underline" : ""}`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

function LogPager({ filter, page, hasMore }: { filter: McpLogFilter; page: number; hasMore: boolean }) {
  return (
    <div className="flex justify-between">
      {page > 1 ? (
        <Link href={hrefOf(filter, page - 1)} className={ACTION_LINK_CLASS}>
          ← 新しい記録
        </Link>
      ) : (
        <span />
      )}
      {hasMore && (
        <Link href={hrefOf(filter, page + 1)} className={ACTION_LINK_CLASS}>
          古い記録 →
        </Link>
      )}
    </div>
  );
}

// MCP の記録の画面 (docs/142 §5)。すぐ止められるように、緊急停止も同じ画面に置く
export default async function McpLogPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string; page?: string }>;
}) {
  const user = await requireSettingsPage();
  if (!isMcpEnabled()) {
    notFound();
  }
  const { show, page: pageParam } = await searchParams;
  const filter = logFilterOf(show);
  const page = pageOf(pageParam);
  const [control, log, hasAlert] = await Promise.all([
    readMcpControl(user),
    tryLoadMcpEvents(user, { filter, page }),
    hasMcpAlert(user),
  ]);

  return (
    <div className="space-y-4">
      <MarkMcpSeen hasAlert={hasAlert} />
      <div className="flex items-baseline justify-between">
        <h1 className="text-lg font-bold">Claude のログ</h1>
        <Link href={MCP_SETTINGS_PATH} className={ACTION_LINK_CLASS}>
          接続の管理
        </Link>
      </div>
      <McpControlPanel stopped={control.stopped} readOnly={control.readOnly} />
      <LogTabs filter={filter} />
      <McpEventList events={log?.events ?? null} />
      <LogPager filter={filter} page={page} hasMore={log?.hasMore ?? false} />
      <p className="text-sm text-gray-600">
        記録は 90 日で消します。本文・トークン・URL の鍵は記録しません (検索の言葉は記録します)。claude.ai と Claude
        のアプリからの接続は、どれも Anthropic のサーバの IP になります。
      </p>
    </div>
  );
}
