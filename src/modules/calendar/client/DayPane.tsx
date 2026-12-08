"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { PANE_BOX_CLASS } from "@/components/panes/paneBox";
import type { ReactNode, RefObject } from "react";
import { newItemId } from "@/lib/items/itemId";
import type { DayEvent } from "../event/monthLayout";
import { DAY_ROW_CLASS, DayEventList } from "./DayEventList";
import { dayLabel } from "./DayHeader";
import { DayRowContent } from "./DayRowParts";
import { EventPopover, type EditingEvent } from "./EventPopover";

// 常に出すのでサーバ描画にも乗る。body への portal はサーバでは作れない (document が無い) ので、
// ハイドレーションが済むまでは何も描かない
const subscribeNothing = () => () => {};

function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
}

// 下に隠れたノートのペインを inert にする (押せない・読み上げない)
function useCoverNotePanes(sectionRef: RefObject<HTMLElement | null>, hydrated: boolean): void {
  useEffect(() => {
    if (!hydrated) {
      return;
    }
    const covered = [
      ...document.querySelectorAll<HTMLElement>("[data-note-pane]"),
    ].filter((el) => el !== sectionRef.current && !el.inert);
    for (const el of covered) {
      el.inert = true;
    }
    return () => {
      for (const el of covered) {
        el.inert = false;
      }
    };
  }, [hydrated, sectionRef]);
}

// 予定の行の本体。押すと行のそばに予定のフォームを浮かせる
function paneRow(event: DayEvent, editing: EditingEvent | null, setEditing: (editing: EditingEvent) => void) {
  return (
    <button
      type="button"
      // ︙ のメニューの「編集」はこれを押す (DayEventList の EVENT_ROW_ATTR)
      data-event-row=""
      aria-haspopup="dialog"
      aria-expanded={editing?.itemId === event.itemId}
      onClick={(e) =>
        setEditing({
          itemId: event.itemId,
          isNew: false,
          anchor: e.currentTarget,
        })
      }
      className={`${DAY_ROW_CLASS} ${editing?.itemId === event.itemId ? "outline-2 -outline-offset-2 outline-yellow-300" : ""}`}
    >
      <DayRowContent event={event} />
    </button>
  );
}

interface DayPaneProps {
  day: string;
  today: string;
  events: readonly DayEvent[];
  loading: boolean;
  query: string;
  // 「今日」を押すたびに変わる。変わったら一覧を先頭まで戻す (docs/126 §1-39)。
  // 日が替わるときは key で作り直されるので、同じ日のまま押したときのための物
  revealKey: number;
  // 下のペインの境界 (core の PaneResizer kind="preview")
  resizer: ReactNode;
}

// 2・3 ペインで、選んだ日の予定をノートのペインの場所に出す (docs/126 §1-6)。
// 予定・「+」を押すと、その行のそばに予定のフォームを浮かせる (EventPopover)。
//
// 器は画像ビューアのペイン (ImageViewerPane) と同じ作り — ノートのペインと
// 同じ PANE_BOX_CLASS.pane を body へ portal し、下に隠れたノートのペインは
// inert にする。data-preview-pane で一覧 (マス目) が器の下に潜らない。
//
// **境界 (PaneResizer) も自分で描く。** 境界はノートのペインが持つ物なので、
// ノートを開いていないカレンダーでは日のペインを出しても掴む所が無い。
// 寸法は同じ所に保存するので、ノートのペインが居て境界が 2 本重なっても
// 同じ位置・同じ動きになる。境界の部品は core から受け取る (resizer。
// 直に import すると循環する。registry.tsx の ResultViewProps)
//
// **閉じる手段は持たない** (docs/126 §1-36)。カレンダーの 2・3 ペインでは日の一覧を
// 常に出す (選んでいなければ今日か月の 1 日)。× も Esc も無く、境界を引き切っても隠さない
export function DayPane({ day, today, events, loading, query, revealKey, resizer }: DayPaneProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const [editing, setEditing] = useState<EditingEvent | null>(null);
  const closeEditing = useCallback(() => setEditing(null), []);
  const hydrated = useHydrated();

  useCoverNotePanes(sectionRef, hydrated);

  useEffect(() => {
    sectionRef.current?.scrollTo({ top: 0 });
  }, [revealKey]);

  // 番号は押したときに振る (描くたびに振ると、開いた後で番号が変わる)
  const add = (anchor: HTMLElement) =>
    setEditing({ itemId: newItemId(), isNew: true, anchor });

  if (!hydrated) {
    return null;
  }
  return createPortal(
    <>
      {resizer}
      <section
        ref={sectionRef}
        data-day-pane=""
        data-preview-pane=""
        data-note-pane=""
        aria-label={`${dayLabel(day)} の予定`}
        // 左右の余白は月の余白の設定と同じ (--pane-side-pad。docs/126 §1-25)。切り欠きの内へは寄せない
        className={`fixed inset-x-0 m-0 overflow-y-auto bg-white pr-[max(var(--pane-side-pad,1rem),env(safe-area-inset-right))] pb-safe pl-[max(var(--pane-side-pad,1rem),env(safe-area-inset-left))] ${PANE_BOX_CLASS.pane}`}
      >
        <div className="pb-3">
          <DayEventList
            day={day}
            today={today}
            events={events}
            loading={loading}
            onAdd={add}
            inlineEdit
            renderRow={(event) => paneRow(event, editing, setEditing)}
          />
        </div>
        {editing !== null && (
          <EventPopover
            key={editing.itemId}
            editing={editing}
            day={day}
            query={query}
            onClose={closeEditing}
          />
        )}
      </section>
    </>,
    document.body,
  );
}
