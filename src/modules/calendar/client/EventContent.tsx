"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Item } from "@/generated/prisma/client";
import { useAsyncAction } from "@/components/hooks/useAsyncAction";
import { SecretBlock } from "@/components/secret/SecretBlock";
import { SecretCancelledError } from "@/lib/secret/prf";
import { allSecretNotations } from "@/lib/secret/secrets";
import { isUnlocked, subscribeSecretLock } from "@/lib/secret/session";
import { unlockWithPasskey } from "@/lib/secret/unlock";
import { attachSecret, attachStateOf, subscribeAttach, type AttachState, type PendingSecret } from "./attachSecret";

// 入力ダイアログは開くまで読まない (SecretBlock と同じ流儀)
const SecretDialog = dynamic(
  () => import("@/components/secret/SecretDialog").then((m) => m.SecretDialog),
  { ssr: false, loading: () => null },
);

// ラベルは本文に平文で残るので、中身の分からない言葉を初めから入れておく
const DEFAULT_LABEL = "予定の内容";

function unlockError(cause: unknown): string | null {
  if (cause instanceof SecretCancelledError) {
    return null; // 自分でやめた操作は失敗として出さない
  }
  console.error("予定の内容を復号化できませんでした", cause);
  return cause instanceof Error && cause.message !== "" ? cause.message : "復号化できませんでした";
}

// 復号化した内容を出しているか。施錠されたら閉じる (解錠し直しても、押すまで出さない)。
// names は本文の断片の名前の並び。開いたまま断片が足されたら閉じる (押していない物を
// 出さない)。削除で減るだけなら、残りは開いたまま
function useDecrypted(names: readonly string[]) {
  const [openedFor, setOpenedFor] = useState<readonly string[] | null>(null);
  const { run, busy, error } = useAsyncAction();
  const close = useCallback(() => setOpenedFor(null), []);
  useEffect(
    () =>
      subscribeSecretLock(() => {
        if (!isUnlocked()) {
          close();
        }
      }),
    [close],
  );
  // 解錠は押した操作の中で済ませる。欄の断片が、それぞれパスキーを呼ばないようにする
  const decrypt = () =>
    run(async () => {
      if (!isUnlocked()) {
        await unlockWithPasskey();
      }
      setOpenedFor(names);
    }, unlockError);
  const isOpen = openedFor !== null && names.every((name) => openedFor.includes(name));
  return { isOpen, decrypt, close, busy, error };
}

// 欄と釦が分かれて置かれる (釦はフォームの「保存」の行、欄はフォームの下) ので、
// 状態をここに持ってフォームから配る
export function useEventContent(itemId: string, item: Item | null) {
  const [writing, setWriting] = useState(false);
  const secrets = item === null ? [] : allSecretNotations(item.memo);
  const decrypted = useDecrypted(secrets.map((secret) => secret.name));
  const snapshot = () => attachStateOf(itemId);
  const state = useSyncExternalStore(subscribeAttach, snapshot, snapshot);
  const attach = (pending: PendingSecret) => {
    if (item !== null) {
      void attachSecret(itemId, item, pending.label, pending.name);
    }
  };
  return { item, secrets, writing, setWriting, state, attach, decrypted };
}

type EventContentState = ReturnType<typeof useEventContent>;

const BUTTON_CLASS = "min-h-10 rounded border border-gray-300 px-3 text-sm hover:bg-gray-100 disabled:opacity-50";

// 内容があれば「復号化」(出している間は「隠す」)、無ければ「内容を暗号化」。追加して
// いない予定には出さない。ゴミ箱の予定は、読めるが足せない
export function EventContentButton({ content, saving = false }: { content: EventContentState; saving?: boolean }) {
  const { item, secrets, state, setWriting, decrypted } = content;
  if (item === null) {
    return null;
  }
  if (secrets.length > 0) {
    return (
      <button
        type="button"
        disabled={decrypted.busy}
        onClick={decrypted.isOpen ? decrypted.close : () => void decrypted.decrypt()}
        className={BUTTON_CLASS}
      >
        {decrypted.isOpen ? "隠す" : "復号化"}
      </button>
    );
  }
  if (item.deletedAt !== null) {
    return null;
  }
  return (
    <button
      type="button"
      // 付けている間と付け損ねた間は足せない (持っている名前を上書きしない)。予定の保存中も
      // 足せない (浮かせたフォームは保存できると閉じて、打ちかけの文が消える)
      disabled={saving || state.kind !== "idle"}
      onClick={() => setWriting(true)}
      className={BUTTON_CLASS}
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
// 今の表示部品で開き、今の入力欄で書いた物を本文に付ける。平文はここを通らない。
//
// **欄は「復号化」を押すまで出さない** — 浮かせたフォームが高くなり、欄が下に隠れる
export function EventContentPanel({ content }: { content: EventContentState }) {
  const { item, secrets, writing, setWriting, state, attach, decrypted } = content;
  if (item === null) {
    return null;
  }
  const isLive = item.deletedAt === null;
  const shown = decrypted.isOpen ? secrets : [];

  return (
    <>
      {(shown.length > 0 || decrypted.error !== null || state.kind !== "idle") && (
        <section aria-label="暗号化した内容" className="space-y-2 rounded border border-gray-300 bg-white p-3">
          <h3 className="text-sm text-gray-600">暗号化した内容</h3>
          {shown.map(({ name, label }) => (
            <SecretBlock
              key={name}
              name={name}
              label={label}
              allowEdit={isLive}
              itemId={item.itemId}
              openOnMount
              onHide={decrypted.close}
            />
          ))}
          {decrypted.error !== null && (
            <p role="alert" className="text-sm text-red-700">
              {decrypted.error}
            </p>
          )}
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
