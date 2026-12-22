"use client";

import dynamic from "next/dynamic";
import { useState, useSyncExternalStore } from "react";
import type { Item } from "@/generated/prisma/client";
import { SecretBlock } from "@/components/secret/SecretBlock";
import { allSecretNotations } from "@/lib/secret/secrets";
import { attachSecret, attachStateOf, subscribeAttach, type AttachState, type PendingSecret } from "./attachSecret";

// 入力ダイアログは開くまで読まない (SecretBlock と同じ流儀)
const SecretDialog = dynamic(
  () => import("@/components/secret/SecretDialog").then((m) => m.SecretDialog),
  { ssr: false, loading: () => null },
);

// ラベルは本文に平文で残るので、中身の分からない言葉を初めから入れておく
const DEFAULT_LABEL = "予定の内容";

// 欄と釦が分かれて置かれる (釦はフォームの「保存」の行、欄はフォームの下) ので、
// 状態をここに持ってフォームから配る
export function useEventContent(itemId: string, item: Item | null) {
  const [writing, setWriting] = useState(false);
  const snapshot = () => attachStateOf(itemId);
  const state = useSyncExternalStore(subscribeAttach, snapshot, snapshot);
  const attach = (pending: PendingSecret) => {
    if (item !== null) {
      void attachSecret(itemId, item, pending.label, pending.name);
    }
  };
  return { item, writing, setWriting, state, attach };
}

type EventContentState = ReturnType<typeof useEventContent>;

// 「内容を暗号化」の釦。追加していない予定とゴミ箱の予定には出さない
export function EventContentButton({ content, saving = false }: { content: EventContentState; saving?: boolean }) {
  const { item, state, setWriting } = content;
  if (item === null || item.deletedAt !== null) {
    return null;
  }
  return (
    <button
      type="button"
      // 付けている間と付け損ねた間は足せない (持っている名前を上書きしない)。予定の保存中も
      // 足せない (浮かせたフォームは保存できると閉じて、打ちかけの文が消える)
      disabled={saving || state.kind !== "idle"}
      onClick={() => setWriting(true)}
      className="min-h-10 rounded border border-gray-300 px-3 text-sm hover:bg-gray-100 disabled:opacity-50"
    >
      内容を暗号化
    </button>
  );
}

function AttachStatus({ state, onRetry }: { state: AttachState; onRetry: (pending: PendingSecret) => void }) {
  if (state.kind === "saving") {
    return <p role="status" className="text-sm text-gray-500">予定に付けています…</p>;
  }
  if (state.kind !== "failed") {
    return null;
  }
  return (
    <p role="alert" className="rounded bg-yellow-50 px-3 py-2 text-sm text-yellow-800">
      内容は暗号化して保存しましたが、予定に付けられませんでした: {state.message}{" "}
      <button type="button" className="underline" onClick={() => onRetry(state.pending)}>
        もう一度付ける
      </button>
    </p>
  );
}

// 予定のフォームの下の「暗号化した内容」の欄と、入力欄 (docs/140 §3)。本文の参照を
// 並べて今の表示部品で開き、今の入力欄で書いた物を本文に付ける。平文はここを通らない。
//
// **内容が無いうちは欄を出さない** — 浮かせたフォームが高くなり、行の上下に
// 収まらなくなる
export function EventContentPanel({ content }: { content: EventContentState }) {
  const { item, writing, setWriting, state, attach } = content;
  if (item === null) {
    return null;
  }
  const secrets = allSecretNotations(item.memo);

  return (
    <>
      {(secrets.length > 0 || state.kind !== "idle") && (
        <section aria-label="暗号化した内容" className="space-y-2 rounded border border-gray-300 bg-white p-3">
          <h3 className="text-sm text-gray-600">暗号化した内容</h3>
          {secrets.map(({ name, label }) => (
            <SecretBlock key={name} name={name} label={label} allowEdit={item.deletedAt === null} />
          ))}
          <AttachStatus state={state} onRetry={attach} />
        </section>
      )}
      {writing && (
        <SecretDialog
          name={null}
          initialText=""
          initialLabel={DEFAULT_LABEL}
          onSaved={(name, label) => {
            setWriting(false);
            attach({ name, label });
          }}
          onClose={() => setWriting(false)}
        />
      )}
    </>
  );
}
