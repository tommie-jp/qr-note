"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { fetchEnvelope } from "@/lib/api/envelope";
import { refreshRouter } from "@/lib/client/navigation";
import { OAUTH_CONTROL_PATH } from "@/lib/oauth/paths";

// 記録を見たことを伝えて、メニューの印を消す。描画の途中ではなく、画面に出てから
// 送る (先読みで「見た」にならないように)
export function MarkMcpSeen({ hasAlert }: { hasAlert: boolean }) {
  const router = useRouter();
  useEffect(() => {
    void fetchEnvelope(OAUTH_CONTROL_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "seen" }),
    })
      .then(() => {
        if (hasAlert) {
          refreshRouter(router);
        }
      })
      // 印が残るだけなので、画面には出さない
      .catch((error: unknown) => console.warn("MCP の記録を見た印を送れませんでした", error));
  }, [hasAlert, router]);
  return null;
}
