"use client";

import { useState } from "react";
import { fetchEnvelope } from "@/lib/api/envelope";
import { OAUTH_DECISION_PATH } from "@/lib/oauth/paths";

// 同意の画面の「許可する / 許可しない」(docs/138-MCP対応計画.md §3-2)。
//
// form の POST にしないのは、頁の CSP (form-action 'self') が外 (claude.ai) への
// 303 を止めるため。fetch で決定を送り、返った届け先へ location.assign で移る。
// 届け先はサーバが登録済みの URL と照らしてから返す (ここでは組み立てない)
export function ConsentButtons({ params }: { params: Readonly<Record<string, string>> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: "allow" | "deny") {
    setBusy(true);
    setError(null);
    try {
      const data = await fetchEnvelope<{ redirect?: unknown }>(OAUTH_DECISION_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...params, decision }),
      });
      if (typeof data?.redirect !== "string") {
        throw new Error("届け先を受け取れませんでした");
      }
      window.location.assign(data.redirect);
    } catch (e) {
      setError(e instanceof Error ? e.message : "許可を送れませんでした");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => decide("allow")}
          disabled={busy}
          className="min-h-11 rounded bg-blue-600 px-4 font-bold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          許可する
        </button>
        <button
          type="button"
          onClick={() => decide("deny")}
          disabled={busy}
          className="min-h-11 rounded border border-gray-300 px-4 text-gray-700 hover:bg-gray-50 disabled:opacity-60"
        >
          許可しない
        </button>
      </div>
      {error !== null && <p className="text-red-600">{error}</p>}
    </div>
  );
}
