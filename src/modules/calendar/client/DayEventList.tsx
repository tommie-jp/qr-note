"use client";

import { useRef, useState, type ReactNode, type RefObject } from "react";
import type { CalendarPrefs, DaySort } from "../event/calendarPrefs";
import { groupBreaks, groupRange, type DayOrder } from "../event/daySort";
import { eventEndLabel, eventTimeLabel, type DayEvent } from "../event/monthLayout";
import type { TimeRange } from "../event/timeOptions";
import { DayHeader } from "./DayHeader";
import { DoneButton, DragHandle, TimeLabel, TitleEditor } from "./DayRowParts";
import { EventRowMenu } from "./EventRowMenu";
import { TimePopover } from "./TimePopover";
import { useTitleLinkClicks } from "./TitleText";
import { currentCalendarPrefs, updateCalendarPrefs, useCalendarPrefs } from "./prefsStore";
import { useCopyPaste } from "./useCopyPaste";
import { eventColor } from "./priorityColor";
import { useEventDrag, moveId, type DragState } from "./useEventDrag";
import { useEventOverrides } from "./useEventOverrides";

// 予定の行は SaiSuke2 と同じく色の帯 (優先度の色は設定から、済みは灰。priorityColor.ts)。
// 高さは 28px (題名の 1 行 24px + 上下 2px。docs/126 §1-26 で 36px から詰めた)。
// 題名が長いときは折り返して行が縦に伸びる (時刻は縦の中央のまま)。
// 左から ︙・時刻 (1 行、終日は「終日」)・済みの釦・題名 (§1-41)。色は行の器 (li) が持つ
export const DAY_ROW_CLASS = "flex min-h-7 min-w-0 flex-1 items-center gap-2 pr-1 text-left text-base leading-6 hover:brightness-95";

// 行の本体 (renderRow が返す、押すとフォーム・ノートを開く要素) の目印。
// ︙ のメニューの「編集」はこれを押したことにする (§1-38)
export const EVENT_ROW_ATTR = "data-event-row";

// 表の罫線 (docs/126 §1-27)。横の線だけ (一覧の上・行の下)。縦の線は引かない (§1-29)
const GRID_LINE = "border-gray-300";
// 優先度順・タグ順で、組の変わる行の上に引く線 (§1-44・§1-46)。罫線より太く濃く
const GROUP_BREAK = "border-t-[3px] border-t-gray-600";

// 予定のいまの時刻 (パネルの初期値)。終日は null
function rangeOf(event: DayEvent): TimeRange | null {
  const start = eventTimeLabel(event);
  return start === null ? null : { start, end: eventEndLabel(event) };
}

// メニュー・時刻のパネルを開いている予定と、押した要素
interface Anchored {
  itemId: string;
  anchor: HTMLElement;
}

// メニューの「編集」… 行の本体を押したことにする。器ごとの動き (2・3 ペインは
// 行のそばのフォーム、1 ペインはノートの予定タブ) をそのまま通る
function editFromMenu(anchor: HTMLElement): void {
  anchor.closest("li")?.querySelector<HTMLElement>(`[${EVENT_ROW_ATTR}]`)?.click();
}

// 行で受ける操作 (どの予定の行かを第 1 引数に取る)
interface EventRowActions {
  openTime: (event: DayEvent, anchor: HTMLElement) => void;
  startRename: (event: DayEvent) => void;
  commitRename: (event: DayEvent, title: string) => void;
  cancelRename: () => void;
  startDrag: (event: DayEvent, e: React.PointerEvent<HTMLButtonElement>) => void;
  toggleMenu: (event: DayEvent, e: React.MouseEvent<HTMLButtonElement>) => void;
  step: (event: DayEvent, delta: -1 | 1) => void;
  toggleDone: (event: DayEvent) => void;
}

function makeRowActions({
  order,
  shown,
  setTiming,
  setRenaming,
  setMenu,
  isAfterDrag,
  startDrag,
  rename,
  reorder,
  toggle,
}: {
  order: DayOrder;
  shown: readonly DayEvent[];
  setTiming: (timing: Anchored) => void;
  setRenaming: (itemId: string | null) => void;
  setMenu: React.Dispatch<React.SetStateAction<Anchored | null>>;
  isAfterDrag: (timeStamp: number) => boolean;
  startDrag: EventRowActions["startDrag"];
  rename: (event: DayEvent, title: string) => void;
  reorder: (ids: readonly string[]) => void;
  toggle: (event: DayEvent, done: boolean) => void;
}): EventRowActions {
  return {
    openTime: (event, anchor) => setTiming({ itemId: event.itemId, anchor }),
    startRename: (event) => setRenaming(event.itemId),
    commitRename: (event, title) => {
      setRenaming(null);
      rename(event, title);
    },
    cancelRename: () => setRenaming(null),
    startDrag,
    // ︙ を押した (動かさずに離した・Enter・Space)。もう一度押すと閉じる
    toggleMenu: (event, e) => {
      if (isAfterDrag(e.timeStamp)) {
        return;
      }
      const anchor = e.currentTarget;
      setMenu((prev) => (prev?.itemId === event.itemId ? null : { itemId: event.itemId, anchor }));
    },
    // ↑ ↓ も組 (優先度順なら同じ優先度) の中だけ動かす (§1-44)
    step: (event, delta) => {
      const ids = shown.map((x) => x.itemId);
      const to = ids.indexOf(event.itemId) + delta;
      const { first, last } = groupRange(order, shown, event.itemId);
      if (to >= first && to <= last) {
        reorder(moveId(ids, event.itemId, to));
      }
    },
    toggleDone: (event) => toggle(event, event.done !== true),
  };
}

// 題名の文字・時刻を押したら、行の動き (フォームを開く) より先に受けて編集にする
function onRowClickCapture(
  e: React.MouseEvent<HTMLLIElement>,
  event: DayEvent,
  inlineEdit: boolean,
  actions: EventRowActions,
): void {
  if (!(e.target instanceof Element)) {
    return;
  }
  const time = e.target.closest<HTMLElement>("[data-event-time]");
  if (!inlineEdit) {
    // 時刻は行の本体の外にある (§1-41)。押したら本体 (ノートを開くリンク) を押したことにする
    if (time !== null) {
      e.currentTarget.querySelector<HTMLElement>(`[${EVENT_ROW_ATTR}]`)?.click();
    }
    return;
  }
  const title = e.target.closest("[data-event-title]");
  if (time === null && title === null) {
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  if (time !== null) {
    actions.openTime(event, time);
  } else {
    actions.startRename(event);
  }
}

interface EventRowProps {
  event: DayEvent;
  color: ReturnType<typeof eventColor>;
  dragging: boolean;
  // 上に組の境目の線を引く (§1-44)。文字はタグ順の組の名前 (§1-46)、undefined は線なし
  breakAbove: string | null | undefined;
  inlineEdit: boolean;
  renaming: string | null;
  menuOpen: boolean;
  actions: EventRowActions;
  renderRow: (event: DayEvent) => ReactNode;
}

// 予定の 1 行 (つまみ・時刻・済み・本体)
function EventRow({ event, color, dragging, breakAbove, inlineEdit, renaming, menuOpen, actions, renderRow }: EventRowProps) {
  return (
    <li
      data-priority={event.priority ?? "normal"}
      data-group-break={breakAbove === undefined ? undefined : (breakAbove ?? "")}
      style={color.style}
      // 行の下の罫線。地を白にした行どうしも見分けが付く
      data-dragging={dragging ? "" : undefined}
      className={`border-b ${GRID_LINE} ${breakAbove === undefined ? "" : GROUP_BREAK} ${color.className} ${
        dragging ? "relative z-10 shadow-lg ring-2 ring-blue-500 ring-inset" : ""
      }`}
      // 題名の文字を押したら、行の動き (フォームを開く) より先に受けて編集にする
      onClickCapture={(e) => onRowClickCapture(e, event, inlineEdit, actions)}
      onKeyDown={(e) => {
        if (inlineEdit && e.key === "F2" && renaming === null) {
          e.preventDefault();
          actions.startRename(event);
        }
      }}
    >
      {/* 組の名前は行 (li) の中に置く。別の li にするとドラッグの行の数え方がずれる */}
      {typeof breakAbove === "string" && (
        <div data-group-label="" className="bg-gray-100 px-2 text-xs leading-5 text-gray-700">
          {breakAbove}
        </div>
      )}
      <div className="flex items-stretch">
        <DragHandle
          event={event}
          menuOpen={menuOpen}
          onPointerDown={(e) => actions.startDrag(event, e)}
          onClick={(e) => actions.toggleMenu(event, e)}
          onStep={(delta) => actions.step(event, delta)}
        />
        <TimeLabel event={event} />
        <DoneButton event={event} onToggle={() => actions.toggleDone(event)} />
        {renaming === event.itemId ? (
          <TitleEditor
            event={event}
            onCommit={(title) => actions.commitRename(event, title)}
            onCancel={actions.cancelRename}
          />
        ) : (
          renderRow(event)
        )}
      </div>
    </li>
  );
}

// 予定の行の並び
function EventRows({
  listRef,
  rows,
  drag,
  prefs,
  rowProps,
  menuItemId,
}: {
  listRef: RefObject<HTMLUListElement | null>;
  rows: readonly DayEvent[];
  drag: DragState | null;
  prefs: CalendarPrefs;
  rowProps: Pick<EventRowProps, "inlineEdit" | "renaming" | "actions" | "renderRow">;
  menuItemId: string | undefined;
}) {
  const breaks = groupBreaks(prefs, rows);
  return (
    <ul ref={listRef} className={`border-t ${GRID_LINE}`}>
      {rows.map((event) => (
        <EventRow
          key={event.itemId}
          event={event}
          color={eventColor(event, prefs)}
          breakAbove={breaks.get(event.itemId)}
          // 掴んだ印は動き始めてから出す (押しただけならメニュー。§1-38)
          dragging={drag?.id === event.itemId && drag.moved}
          menuOpen={menuItemId === event.itemId}
          {...rowProps}
        />
      ))}
    </ul>
  );
}

// ︙ のメニューから呼ぶ操作 (編集は行の本体を押すので持たない)
interface MenuActions {
  remove: (event: DayEvent) => void;
  copy: (event: DayEvent) => void;
  // コピーした予定が無ければ undefined (「予定をペースト」を出さない。§1-40)
  paste: (() => void) | undefined;
}

// ︙ のメニュー (§1-38・§1-40)
function RowMenuOverlay({ menu, event, actions, onClose }: { menu: Anchored; event: DayEvent; actions: MenuActions; onClose: () => void }) {
  return (
    <EventRowMenu
      title={event.title || "(無題)"}
      anchor={menu.anchor}
      onEdit={() => editFromMenu(menu.anchor)}
      onCopy={() => actions.copy(event)}
      onPaste={actions.paste}
      onDelete={() => actions.remove(event)}
      onClose={onClose}
    />
  );
}

// 時刻のパネル・︙ のメニュー・保存の失敗
function DayEventOverlays({
  shown,
  timing,
  menu,
  error,
  onCloseTiming,
  onCloseMenu,
  retime,
  menuActions,
}: {
  shown: readonly DayEvent[];
  timing: Anchored | null;
  menu: Anchored | null;
  error: string | null;
  onCloseTiming: () => void;
  onCloseMenu: () => void;
  retime: (event: DayEvent, range: TimeRange | null) => void;
  menuActions: MenuActions;
}) {
  const timingEvent = timing === null ? undefined : shown.find((e) => e.itemId === timing.itemId);
  const menuEvent = menu === null ? undefined : shown.find((e) => e.itemId === menu.itemId);
  return (
    <>
      {timing !== null && timingEvent !== undefined && (
        <TimePopover
          // 押し直した時刻・別の予定ごとに作り直す (置き場所を測り直す)
          key={timing.itemId}
          anchor={timing.anchor}
          range={rangeOf(timingEvent)}
          onChange={(range) => retime(timingEvent, range)}
          onClose={onCloseTiming}
        />
      )}
      {menu !== null && menuEvent !== undefined && (
        // 別の予定の ︙ を押したら作り直す (置き場所を測り直す)
        <RowMenuOverlay key={menu.itemId} menu={menu} event={menuEvent} actions={menuActions} onClose={onCloseMenu} />
      )}
      {error !== null && (
        <p role="alert" className="mt-1 rounded bg-yellow-50 px-2 py-1 text-sm text-yellow-800">
          {error}
        </p>
      )}
    </>
  );
}

// 日の一覧の並びを変える (設定に保存。月のマスも同じ並びになる。§1-44)
function setDaySort(daySort: DaySort): void {
  updateCalendarPrefs({ ...currentCalendarPrefs(), daySort });
}

// 一覧の上に開く物の状態。︙ のメニュー (§1-38)・時刻のパネルを開いている予定と押した要素、
// 題名を直している予定
function useOpenedParts() {
  const [menu, setMenu] = useState<Anchored | null>(null);
  const [timing, setTiming] = useState<Anchored | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  return { menu, setMenu, timing, setTiming, renaming, setRenaming };
}

interface DayEventListProps {
  day: string;
  // 今日 (JST)。見出しの「(今日)」「(3日前)」に使う (§1-42)
  today: string;
  events: readonly DayEvent[];
  // 月の予定がまだ届いていない (「予定はありません」と言わない)
  loading: boolean;
  // 押した「+」の要素を渡す (そのそばにフォームを出すため)
  onAdd: (button: HTMLElement) => void;
  renderRow: (event: DayEvent) => ReactNode;
  // 見出し行の右端に足す物 (ペインの「閉じる」)
  trailing?: ReactNode;
  // 題名・時刻をその場で直せるか。1 ペインの浮かせる一覧はリンクで、押した瞬間に
  // ノートへ移る (clientNoteNav が先に受ける) ので付けない
  inlineEdit?: boolean;
}

// 選んだ日の見出し・「+」・予定の行 (docs/126 §1-6)。浮かせた一覧 (1 ペイン) と
// 下のペイン (2・3 ペイン) が共有する。行を押したときの動きは器が決める (renderRow)。
// 行の左端は並べ替えのつまみ (︙、§1-15) と「済み」の釦 (docs/126 §1-8)。inlineEdit なら題名の文字を押すと
// その場で直せ (§1-13。F2 でも)、時刻を押すと 15 分刻みの時刻のパネルが出る (§1-14)
export function DayEventList({
  day,
  today,
  events,
  loading,
  onAdd,
  renderRow,
  trailing,
  inlineEdit = false,
}: DayEventListProps) {
  const { prefs } = useCalendarPrefs();
  const { shown, toggle, rename, retime, reorder, move, remove, error } = useEventOverrides(events, prefs);
  const rootRef = useRef<HTMLDivElement>(null);
  useTitleLinkClicks(rootRef);
  const listRef = useRef<HTMLUListElement>(null);
  const { menu, setMenu, timing, setTiming, renaming, setRenaming } = useOpenedParts();
  const closeMenu = () => setMenu(null);
  // rows … ドラッグ中は指の位置の並び
  const { drag, rows, startDrag, isAfterDrag } = useEventDrag({ day, order: prefs, shown, listRef, closeMenu, move, reorder });
  const { copy, paste, error: pasteError } = useCopyPaste(day);
  const actions = makeRowActions({ order: prefs, shown, setTiming, setRenaming, setMenu, isAfterDrag, startDrag, rename, reorder, toggle });
  return (
    <div ref={rootRef}>
      <DayHeader day={day} today={today} sort={prefs.daySort} onSort={setDaySort} onAdd={onAdd} onPaste={paste} trailing={trailing} />
      {events.length === 0 ? (
        <p className="px-2 py-2 text-base text-gray-500">{loading ? "読み込み中…" : "予定はありません"}</p>
      ) : (
        <EventRows
          listRef={listRef}
          rows={rows}
          drag={drag}
          prefs={prefs}
          rowProps={{ inlineEdit, renaming, actions, renderRow }}
          menuItemId={menu?.itemId}
        />
      )}
      <DayEventOverlays
        shown={shown}
        timing={timing}
        menu={menu}
        error={error ?? pasteError}
        onCloseTiming={() => setTiming(null)}
        onCloseMenu={closeMenu}
        retime={retime}
        menuActions={{ remove, copy, paste }}
      />
    </div>
  );
}
