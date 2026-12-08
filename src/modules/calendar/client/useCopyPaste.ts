"use client";

import { useRef, useState } from "react";
import type { DayEvent } from "../event/monthLayout";
import { copyEvent, useCopiedEvent } from "./copiedEvent";
import { pasteEvent } from "./eventDone";

// 日の一覧の「予定をコピー」「予定をペースト」(docs/126 §1-40)。
// paste は undefined なら出さない (コピーした予定が無い)。貼った予定は月の予定の
// 取り直し (invalidateCalendar) で一覧に現れる。保存が済むまで重ねて押しても 1 件だけ作る
export function useCopyPaste(day: string) {
  const copied = useCopiedEvent();
  const [error, setError] = useState<string | null>(null);
  const pasting = useRef(false);

  const copy = (event: DayEvent) => setError(copyEvent({ itemId: event.itemId, title: event.title }));

  const paste =
    copied === null
      ? undefined
      : () => {
          if (pasting.current) {
            return;
          }
          pasting.current = true;
          setError(null);
          void pasteEvent(copied.itemId, day).then((message) => {
            pasting.current = false;
            setError(message);
          });
        };

  return { copy, paste, error };
}
