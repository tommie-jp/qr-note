"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PanelError } from "@/components/oauth/PanelError";
import { useServerState } from "@/components/oauth/useServerState";
import { fetchEnvelope } from "@/lib/api/envelope";
import { refreshRouter } from "@/lib/client/navigation";
import { OAUTH_CONTROL_PATH } from "@/lib/oauth/paths";

export interface McpControlProps {
  stopped: boolean;
  readOnly: "manual" | "limit" | null;
}

type Action = "stop" | "resume" | "readonly_on" | "readonly_off";

const BUTTON_CLASS = "min-h-11 rounded px-4 disabled:opacity-60";
const STOP_CLASS = `${BUTTON_CLASS} bg-red-600 font-bold text-white hover:bg-red-700`;
const PLAIN_CLASS = `${BUTTON_CLASS} border border-gray-300 text-gray-700 hover:bg-gray-50`;

const statusOf = ({ stopped, readOnly }: McpControlProps): string => {
  if (stopped) {
    return "緊急停止中です。Claude からは何もできません。接続は残しています。";
  }
  if (readOnly === "limit") {
    return "読み取り専用です (1 時間の書き込みの上限を超えたため)。";
  }
  return readOnly === "manual" ? "読み取り専用です。Claude は読むことだけできます。" : "動いています。";
};

// 緊急停止と読み取り専用の切り替え (docs/142 §4)。止める側は 1 回押すだけ。
// 動かす側はサーバが「ログインし直して 10 分以内」を求める
export function McpControlPanel(props: McpControlProps) {
  const { state, isBusy, error, send } = useMcpControl(props);
  const tone = state.stopped || state.readOnly !== null ? "border-red-300 bg-red-50" : "border-gray-200";
  const button = (action: Action, label: string, className: string) => (
    <button type="button" onClick={() => send(action)} disabled={isBusy} className={className}>
      {label}
    </button>
  );
  return (
    <section className={`space-y-3 rounded border p-3 ${tone}`}>
      <p className="font-bold">{statusOf(state)}</p>
      <div className="flex flex-wrap gap-3">
        {state.stopped
          ? button("resume", "停止を解く", PLAIN_CLASS)
          : button("stop", "緊急停止", STOP_CLASS)}
        {state.readOnly === null
          ? button("readonly_on", "読み取り専用にする", PLAIN_CLASS)
          : button("readonly_off", "書き込みを許す", PLAIN_CLASS)}
      </div>
      {error !== null && <PanelError message={error} />}
    </section>
  );
}

function useMcpControl(initial: McpControlProps) {
  const router = useRouter();
  const [stopped, setStopped] = useServerState(initial.stopped);
  const [readOnly, setReadOnly] = useServerState(initial.readOnly);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(action: Action) {
    setIsBusy(true);
    setError(null);
    try {
      const data = await fetchEnvelope<McpControlProps>(OAUTH_CONTROL_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      setStopped(data.stopped);
      setReadOnly(data.readOnly);
      // 同じ画面の記録の一覧にも、この操作を出す
      refreshRouter(router);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作に失敗しました");
    } finally {
      setIsBusy(false);
    }
  }

  return { state: { stopped, readOnly }, isBusy, error, send };
}
