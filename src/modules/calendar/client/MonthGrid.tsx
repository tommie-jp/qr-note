"use client";

import type { CalendarPrefs } from "../event/calendarPrefs";
import { dayProgress, type DayProgress } from "../event/dayProgress";
import { holidayName } from "../event/holidays";
import { isClosed, type DayEvent } from "../event/monthLayout";
import { SIDE_PADDING_PX } from "@/lib/prefs/paneSidePadding";
import { DATE_SIZE_CLASS, EVENT_SIZE_CLASS } from "./dateSize";
import { useCalendarPrefs } from "./prefsStore";
import { eventColor } from "./priorityColor";

// 月のマス目 (docs/126 §1-3・§1-10)。月曜始まりの 7 列。見た目は iPhone の
// SaiSuke2 に寄せる (大きな日付、色の帯の予定、土日・祝日は薄いピンク、
// 今日は日付の帯が緑・選んだ日は黄。今日はさらにマス全体を赤い枠で囲み、選んだ日はマス全体を薄い黄で塗る)。
//
// マスの中の予定は**押せる物にしない**。iPhone 幅ではマスが 55px ほどで、
// 中の文字をリンクにすると日を選ぶつもりの指が予定を開いてしまう。
// 日を押すとその日の予定が並び (DayPane / DayPopover)、そこから開く
const WEEKDAYS = ["月", "火", "水", "木", "金", "土", "日"] as const;
// 1 マスに出す行 (祝日名 + 予定) の数は設定 (eventsPerDay、3〜20)。超えた分は右下の角に「+N」。
// **マスの高さは予定の数で変えない** (週の行が伸び縮みすると月の見た目が揃わない)。
// 高さは 日付 24 + 行 20 × N + 間 1 × N + 枠 1 で、行数とは対 (3 行で 88px)。
// 行を増やすと月は画面より縦に長くなり、送って見る前提 (docs/126 §1-19)。
// 日付・予定の文字の大きさは設定で変わるが、行の高さ (leading-6・leading-5) は変えない
export function cellHeightPx(lines: number): number {
  return 25 + 21 * lines;
}

// 月の左右の余白 (docs/126 §1-19)。結果の器は画面の余白 (px-safe、1rem か safe-area の
// 大きいほう) まで広がっている (-mx-safe px-safe)。マス目だけをそこへ出し、残す余白を
// 0 / 8px / 16px にする。safe-area (iPhone の切り欠き) より内へは出さない
// 日付の右に寄せる進み具合 (docs/126 §1-21・§1-43)。すべて済み (今日までの予定の無い日も) は ✓、
// 残りがあれば「残n」。日付の大きさの設定に関わらず 12px (マスの幅は iPhone で 55px ほど)
function ProgressMark({ progress }: { progress: DayProgress | null }) {
  if (progress === null) {
    return null;
  }
  if (progress.kind === "done") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        data-day-progress="done"
        className="size-4 shrink-0 text-emerald-600"
      >
        <path d="M4.5 12.5l5 5 10-11" />
      </svg>
    );
  }
  return (
    <span aria-hidden="true" data-day-progress="left" className="shrink-0 text-xs leading-6 text-gray-700">
      残{progress.count}
    </span>
  );
}

function progressLabel(progress: DayProgress | null): string {
  if (progress === null) {
    return "";
  }
  return progress.kind === "done" ? " すべて済み" : ` 残り ${progress.count} 件`;
}


function bleed(side: "left" | "right", keep: string): string {
  const inset = `env(safe-area-inset-${side})`;
  return `calc(max(${keep}, ${inset}) - max(1rem, ${inset}))`;
}

// 左右の余白の設定ぶん、マス目と曜日の行を画面の余白へはみ出させる
function useBleedStyle(): { marginLeft: string; marginRight: string } {
  const { prefs } = useCalendarPrefs();
  const keep = `${SIDE_PADDING_PX[prefs.sidePadding]}px`;
  return { marginLeft: bleed("left", keep), marginRight: bleed("right", keep) };
}

// 曜日の行。マス目と別の部品にして、見出し行と一緒に上端へ貼り付ける (docs/126 §1-28)。
// 下の罫線はマス目の上端の線を兼ねる。今日がマス目にあれば、その曜日を黄で塗る (§1-48)
export function WeekdayHeader({ days, today }: { days: readonly string[]; today: string }) {
  const todayIndex = days.indexOf(today);
  const todayColumn = todayIndex < 0 ? null : todayIndex % WEEKDAYS.length;
  return (
    <div
      className="grid grid-cols-7 border-t border-l border-gray-200 text-center text-sm leading-5 select-none"
      style={useBleedStyle()}
      aria-hidden="true"
    >
      {WEEKDAYS.map((label, column) => (
        <div
          key={label}
          data-today-weekday={column === todayColumn ? "" : undefined}
          className={`border-r border-b border-gray-200 py-0.5 ${
            column === todayColumn ? "bg-yellow-300 font-bold text-gray-900" : "text-gray-700"
          }`}
        >
          {label}
        </div>
      ))}
    </div>
  );
}

// マスの中の予定 (入るだけ)
function CellEvents({ events, prefs }: { events: readonly DayEvent[]; prefs: CalendarPrefs }) {
  return (
    <>
      {events.map((event) => {
        const color = eventColor(event, prefs);
        return (
          <span
            key={event.itemId}
            style={color.style}
            // 色は優先度 (高い 赤・標準 橙・低い 緑)。済みとキャンセルは灰に取り消し線
            // (日の中では最後に並ぶ。eventsByDay)
            data-priority={event.priority ?? "normal"}
            // はみ出した題名は「…」を付けずに切る (docs/126 §1-22。狭いマスでは
            // … が 1 文字ぶんを食い、読める字が減る)
            className={`shrink-0 overflow-hidden rounded-sm px-0.5 leading-5 whitespace-nowrap ${EVENT_SIZE_CLASS[prefs.eventSize]} ${color.className} ${
              isClosed(event) ? "line-through" : ""
            }`}
          >
            {event.title || "(無題)"}
          </span>
        );
      })}
    </>
  );
}

interface DayCellProps {
  day: string;
  // マス目の中の位置 (0 始まり。7 で割った余りが曜日の列)
  index: number;
  month: string;
  events: readonly DayEvent[];
  today: string;
  selected: string | null;
  prefs: CalendarPrefs;
  height: number;
  onSelect: (day: string, cell: HTMLElement) => void;
}

// マスの器の地の色。選んだ日 (カーソル) はマス全体を薄い黄で塗る。今日は「線」(赤い枠)、
// 選んだ日は「面」(黄の塗り) と見え方を分け、今日を選んでも両方が読めるようにする。
// 黄は日付の帯の選択色とそろえる。選んでいる間は休日のピンクより選択を優先する
// (祝日名はマスに文字で出るので、休日だとは読める)
function cellBackground(isSelected: boolean, isOffDay: boolean): string {
  if (isSelected) {
    return "bg-yellow-100";
  }
  return isOffDay ? "bg-pink-50" : "bg-white";
}

// マスの器のクラス。data-drop-target … 日の一覧の ︙ をこのマスへドラッグ中
// (DayEventList が付け外しする)
function cellClass(isSelected: boolean, isOffDay: boolean): string {
  return `relative flex min-w-0 flex-col items-stretch gap-px overflow-hidden border-r border-b border-gray-200 text-left align-top hover:brightness-95 data-drop-target:ring-4 data-drop-target:ring-blue-500 data-drop-target:ring-inset ${cellBackground(
    isSelected,
    isOffDay,
  )}`;
}

// 今日のマスを囲む赤い枠。日付の帯の緑は選ぶと黄に替わるので、選んでも消えない目印を
// 別に置く。器の ring (box-shadow) は背景の層に描かれ、日付の帯や予定の色帯に隠れるので、
// 中身より上に重ねる要素で描く。inset-0 でマスの内側に収め、隣のマスへはみ出さない
function TodayFrame() {
  return (
    <span
      aria-hidden="true"
      data-today-frame=""
      className="pointer-events-none absolute inset-0 ring-[3px] ring-red-500 ring-inset"
    />
  );
}

// 1 日のマス
function DayCell({ day, index, month, events, today, selected, prefs, height, onSelect }: DayCellProps) {
  const inMonth = day.startsWith(month);
  const isToday = day === today;
  const isSelected = day === selected;
  const dayNumber = Number(day.slice(8));
  // 土日・祝日・休日はマスを薄いピンクにする (docs/126 §1-9)
  const holiday = holidayName(day);
  const isWeekend = index % 7 >= 5;
  const eventLines = prefs.eventsPerDay - (holiday === null ? 0 : 1);
  const hidden = events.length - eventLines;
  const progress = dayProgress(events, day, today);
  return (
    <button
      type="button"
      role="gridcell"
      aria-selected={isSelected}
      aria-haspopup="dialog"
      aria-expanded={isSelected}
      aria-label={`${Number(day.slice(5, 7))}月${dayNumber}日${holiday === null ? "" : ` ${holiday}`} ${events.length} 件${progressLabel(progress)}`}
      data-day={day}
      data-holiday={holiday ?? undefined}
      onClick={(event) => onSelect(day, event.currentTarget)}
      style={{ height }}
      className={cellClass(isSelected, holiday !== null || isWeekend)}
    >
      {/* 日付の帯。今日は緑、選んだ日は黄 (SaiSuke2 と同じ) */}
      <span
        className={`flex shrink-0 items-center justify-between gap-0.5 px-1 leading-6 ${DATE_SIZE_CLASS[prefs.dateSize]} ${
          isSelected ? "bg-yellow-200" : isToday ? "bg-green-300" : ""
        } ${inMonth ? "text-gray-900" : "text-gray-400"}`}
      >
        {dayNumber}
        <ProgressMark progress={progress} />
      </span>
      {holiday !== null && (
        <span className="shrink-0 truncate px-0.5 text-sm leading-5 text-gray-900">
          {holiday}
        </span>
      )}
      <CellEvents events={events.slice(0, eventLines)} prefs={prefs} />
      {hidden > 0 && (
        <span className="absolute right-0 bottom-0 rounded-tl-sm bg-gray-600/80 px-0.5 text-[0.625rem] leading-3 text-white">
          +{hidden}
        </span>
      )}
      {isToday && <TodayFrame />}
    </button>
  );
}

export function MonthGrid({
  month,
  days,
  byDay,
  today,
  selected,
  onSelect,
}: {
  month: string;
  days: readonly string[];
  byDay: ReadonlyMap<string, readonly DayEvent[]>;
  today: string;
  selected: string | null;
  // 押したマスの要素も渡す (浮かせる一覧の位置を測る)
  onSelect: (day: string, cell: HTMLElement) => void;
}) {
  const { prefs } = useCalendarPrefs();
  const height = cellHeightPx(prefs.eventsPerDay);
  return (
    <div className="select-none" data-calendar-grid="" style={useBleedStyle()}>
      <div
        className="grid grid-cols-7 border-l border-gray-200"
        role="grid"
        aria-label={`${month} の予定`}
      >
        {days.map((day, i) => (
          <DayCell
            key={day}
            day={day}
            index={i}
            month={month}
            events={byDay.get(day) ?? []}
            today={today}
            selected={selected}
            prefs={prefs}
            height={height}
            onSelect={onSelect}
          />
        ))}
      </div>
    </div>
  );
}
