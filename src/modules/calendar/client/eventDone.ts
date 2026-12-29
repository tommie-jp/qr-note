// 日の一覧から予定の本文を少しだけ書き換えて保存する (docs/126 §1-8・§1-13)。
// 「済み」(予定の行の done=、setEventDone) と、題名のインライン編集
// (先頭の見出し、setEventTitle)、時刻のパネル (予定の行の start= end=、setEventTime)。
//
// 本文は控え (noteCache) から読む。控えが古くて 409 になったら、1 度だけ
// 取り直してやり直す — 押した人に「読み直す」をさせるほどの操作ではない
import { isItemDto } from "@/lib/api/itemDto";
import { trashItemsAction } from "@/lib/client/actions";
import { noteWritten } from "@/lib/client/invalidate";
import { noteCache } from "@/lib/client/noteStore";
import { formatBase } from "@/lib/editor/saveBase";
import { newItemId } from "@/lib/items/itemId";
import { copiedEventMemo, moveEventDate, setEventCancelled, setEventDone, setEventOrder, setEventTime, setEventTitle } from "../event/eventMemo";
import { jstToday } from "../event/monthLayout";
import { invalidateCalendar } from "./calendarStore";
import { putMemo } from "./saveMemo";

// 失敗したら利用者に見せる文を返す。保存できたら null
export function saveEventDone(itemId: string, done: boolean): Promise<string | null> {
  return saveEventEdit(itemId, (memo) => setEventDone(memo, done ? jstToday() : null));
}

// 日の一覧の赤い四角を押してキャンセルを取り消す (docs/126 §1-49)。付けるのは予定のフォーム
export function restoreCancelledEvent(itemId: string): Promise<string | null> {
  return saveEventEdit(itemId, (memo) => setEventCancelled(memo, null));
}

export function saveEventTitle(itemId: string, title: string): Promise<string | null> {
  return saveEventEdit(itemId, (memo) => setEventTitle(memo, title));
}

// start が null なら終日にする
export function saveEventTime(itemId: string, start: string | null, end: string | null): Promise<string | null> {
  return saveEventEdit(itemId, (memo) => setEventTime(memo, start, end));
}

export function saveEventDate(itemId: string, date: string): Promise<string | null> {
  return saveEventEdit(itemId, (memo) => moveEventDate(memo, date));
}

export function saveEventOrder(itemId: string, order: number): Promise<string | null> {
  return saveEventEdit(itemId, (memo) => setEventOrder(memo, order));
}

// 日の一覧の ︙ のメニューの「削除」(docs/126 §1-38)。予定のフォームの「ゴミ箱へ」と
// 同じくゴミ箱へ移す (ゴミ箱から戻せるので確かめない)
export async function trashEvent(itemId: string): Promise<string | null> {
  const form = new FormData();
  form.append("itemId", itemId);
  try {
    await trashItemsAction(form);
  } catch (error) {
    return `削除できませんでした: ${error instanceof Error ? error.message : String(error)}`;
  }
  invalidateCalendar();
  return null;
}

// 日の一覧の ︙ の「予定をペースト」(docs/126 §1-40)。コピーした予定の本文を
// いま読み、日付を貼る日へ移した新しいノートを作る (copiedEventMemo)
export async function pasteEvent(sourceId: string, day: string): Promise<string | null> {
  let item;
  try {
    ({ item } = await noteCache.load(sourceId, { force: true }));
  } catch (error) {
    return `コピーした予定を読み込めませんでした: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (item === null) {
    return "コピーした予定が見つかりません (削除された可能性があります)";
  }
  const itemId = newItemId();
  const result = await putMemo(itemId, copiedEventMemo(item.memo, day), formatBase(null));
  if (result.kind !== "saved") {
    return result.message;
  }
  noteWritten(itemId, isItemDto(result.dto) ? result.dto : undefined);
  invalidateCalendar();
  return null;
}

// edit は本文を受けて書き換えた本文を返す。変わらなければ保存しない
async function saveEventEdit(itemId: string, edit: (memo: string) => string): Promise<string | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let item;
    try {
      ({ item } = await noteCache.load(itemId, { force: attempt > 0 }));
    } catch (error) {
      return `ノートを読み込めませんでした: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (item === null) {
      return "このノートは見つかりません";
    }
    const memo = edit(item.memo);
    if (memo === item.memo) {
      return null;
    }
    const result = await putMemo(itemId, memo, formatBase(item.updatedAt));
    if (result.kind === "saved") {
      noteWritten(itemId, isItemDto(result.dto) ? result.dto : undefined);
      invalidateCalendar();
      return null;
    }
    if (!result.reload) {
      return result.message;
    }
  }
  return "別の画面でこのノートが書き換えられています。もう一度押してください。";
}
