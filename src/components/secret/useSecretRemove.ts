"use client";

import { useAsyncAction } from "@/components/hooks/useAsyncAction";
import { secretText, type SecretContent } from "@/lib/secret/content";
import { secretMimeKind } from "@/lib/secret/payload";
import { removeSecretContent } from "@/lib/secret/remove";
import { allSecretNames } from "@/lib/secret/secrets";

// 開いた内容の「削除」(docs/141)。中身を開いた人だけが押せる形にしてある —
// 何を消すかを見てから消す

const CONFIRM_MESSAGE = "この内容を削除します。元に戻せません";
const NESTED_MESSAGE = "中の画像・音声・動画も削除します";
const KEPT_MESSAGE =
  "このノートから外しました。ほかのノートや内容でも使っているので、暗号化した内容は残しています";

function removeErrorMessage(cause: unknown): string {
  console.error("暗号化した内容を削除できませんでした", cause);
  return cause instanceof Error && cause.message !== "" ? cause.message : "削除できませんでした";
}

// 中身が文章なら、中で参照している添付の名前。**画面の描き上がりではなく中身の種別で
// 決める** — 添付を読み込んでいる間に押しても拾えるように
function nestedNames(content: SecretContent | null): string[] {
  if (content === null) {
    return [];
  }
  const kind = secretMimeKind(content.mime);
  return kind === null || kind === "text" ? allSecretNames(secretText(content)) : [];
}

export function useSecretRemove(
  name: string,
  itemId: string | undefined,
  content: SecretContent | null,
) {
  const { run, busy, error } = useAsyncAction();

  const remove = (from: string) => {
    const nested = nestedNames(content);
    const message = nested.length > 0 ? `${CONFIRM_MESSAGE}\n${NESTED_MESSAGE}` : CONFIRM_MESSAGE;
    if (!window.confirm(message)) {
      return;
    }
    void run(async () => {
      const { kept } = await removeSecretContent(from, name, nested);
      if (kept) {
        window.alert(KEPT_MESSAGE);
      }
    }, removeErrorMessage);
  };

  return {
    remove: itemId === undefined ? undefined : () => remove(itemId),
    isRemoving: busy,
    removeError: error,
  };
}
