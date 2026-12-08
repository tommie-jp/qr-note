"use client";

import { useMemo } from "react";
import { BusyNotice } from "@/components/chrome/BusyNotice";
import { TrashActionBar } from "@/components/bottombar/TrashActionBar";
import { buildNotePreviews } from "@/components/item/NotePreviewThumb";
import { TrashList } from "@/components/trash/TrashList";
import {
  emptyTrashAction,
  purgeItemsAction,
  restoreItemsAction,
  setTrashSortAction,
  setViewModeAction,
} from "@/lib/client/actions";
import { trashCache } from "@/lib/client/listStore";
import { buildMathTexts } from "@/lib/markdown/mathText";
import { useShownViewMode } from "@/lib/prefs/pendingViewMode";
import { fetchViewOf } from "@/lib/prefs/viewMode";
import { rowLayoutOf, shownRowFields, type ListDisplay } from "@/lib/prefs/listDisplay";
import { rowSizeOf } from "@/lib/items/itemRowDecor";
import { refreshServerView } from "@/lib/client/navigation";
import { switchViewMode } from "@/components/search/switchViewMode";
import type { TrashSort } from "@/lib/validation";

// ゴミ箱の一覧 (docs/123 §4-3)。材料は GET /api/trash、プレビューと数式は端末で
export function TrashScreen({
  sort,
  serverDisplay,
  isProd,
}: {
  sort: TrashSort;
  serverDisplay: ListDisplay;
  isProd: boolean;
}) {
  const display = useShownViewMode(serverDisplay);
  const { view } = display;
  // 控えの鍵はリストとグリッドを同じ値に畳む (検索一覧と同じ。fetchViewOf)
  const entry = trashCache.useEntry({ sort, view: fetchViewOf(view) });
  const value = entry?.value;
  const fields = shownRowFields(display);
  const mathMode = view !== "image" && fields.body ? "both" : "title";
  const previewSize =
    view === "image" || !fields.img ? null : rowSizeOf({ layout: rowLayoutOf(view), fields });
  const mathTexts = useMemo(
    () => (value ? buildMathTexts(value.items, mathMode) : {}),
    [value, mathMode],
  );
  const notePreviews = useMemo(
    () => (value ? buildNotePreviews(value.items, value.circuitThumbs, previewSize) : {}),
    [value, previewSize],
  );

  return (
    <>
      {value === undefined ? (
        entry?.error ? (
          <p role="alert" className="rounded bg-yellow-50 px-3 py-2 text-yellow-800">
            ゴミ箱を読み込めませんでした: {entry.error.message}
          </p>
        ) : (
          <BusyNotice role="status" busy>
            ゴミ箱を読み込み中…
          </BusyNotice>
        )
      ) : (
        <div className={entry?.stale || entry?.loading ? "opacity-50 transition-opacity" : undefined}>
          <TrashList
            items={value.items}
            view={view}
            fields={fields}
            restoreAction={restoreItemsAction}
            purgeAction={purgeItemsAction}
            emptyTrashAction={emptyTrashAction}
            circuitThumbs={value.circuitThumbs}
            mathTexts={mathTexts}
            notePreviews={notePreviews}
          />
        </div>
      )}
      <TrashActionBar
        display={display}
        sort={sort}
        viewAction={setViewModeAction}
        onDisplayChange={(next) => void switchViewMode(next, refreshServerView)}
        sortAction={setTrashSortAction}
        isProd={isProd}
      />
    </>
  );
}
