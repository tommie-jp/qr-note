"use client";

import type { ReactNode } from "react";
import { PasteIcon } from "@/components/icons";
import { DAY_SORTS, type DaySort } from "../event/calendarPrefs";
import { holidayName } from "../event/holidays";
import { relativeDayLabel } from "../event/relativeDay";
import { useCalendarPrefs } from "./prefsStore";

// 日の一覧の見出し (日付・今日からの隔たり・祝日・「+」・「ペースト」)。DayEventList から分けた

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"] as const;

export function dayLabel(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return `${Number(day.slice(5, 7))}月${Number(day.slice(8))}日 (${WEEKDAYS[weekday]})`;
}

// 見出しに見せる形 (SaiSuke2 と同じ「10/31 土曜日」)。読み上げの名前は dayLabel
export function dayTitle(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return `${Number(day.slice(5, 7))}/${Number(day.slice(8))} ${WEEKDAYS[weekday]}曜日`;
}

const HEADER_BUTTON_CLASS =
  "flex size-7 shrink-0 items-center justify-center rounded bg-white text-lg leading-none font-medium text-emerald-700 active:bg-gray-100";

// 日の一覧の並び (手動・優先度順・タグ順。docs/126 §1-44・§1-46)。帯の幅は iPhone で
// 狭いので、釦を並べず select にする (押すと OS の選択画面が出る)。タグ順は設定の
// 「タグの釦」の順に並べるので、その一覧が空のうちは選べない
function SortSelect({ sort, onSort }: { sort: DaySort; onSort: (sort: DaySort) => void }) {
  const { tags } = useCalendarPrefs().prefs;
  return (
    <label className="flex h-7 shrink-0 items-center rounded bg-white pl-1 text-sm text-emerald-800">
      <span aria-hidden="true">⇅</span>
      <select
        data-day-sort=""
        aria-label="並び"
        value={sort}
        onChange={(e) => onSort(e.target.value as DaySort)}
        className="h-7 cursor-pointer appearance-none bg-transparent pr-1 pl-0.5 text-sm text-emerald-800"
      >
        {DAY_SORTS.map((option) => (
          <option key={option.value} value={option.value} disabled={option.value === "tag" && tags.length === 0}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// コピーした予定をこの日に貼る釦 (§1-40)
function PasteButton({ onPaste }: { onPaste: () => void }) {
  return (
    <button
      type="button"
      onClick={onPaste}
      aria-label="予定をペースト"
      title="コピーした予定をこの日に貼る"
      className={`${HEADER_BUTTON_CLASS} [&_svg]:size-5`}
    >
      <PasteIcon />
    </button>
  );
}

// 見出しの帯 (SaiSuke2 と同じ緑。今日は黄に濃い文字。docs/126 §1-48)。日付の後ろに「(今日)」「(3日前)」など (docs/126 §1-42)。
// onPaste があればペーストの釦を「+」の左に出す (予定をコピーしてあるときだけ。§1-40)。
// 並び (§1-44) はペーストの左
export function DayHeader({
  day,
  today,
  sort,
  onSort,
  onAdd,
  onPaste,
  trailing,
}: {
  day: string;
  today: string;
  sort: DaySort;
  onSort: (sort: DaySort) => void;
  onAdd: (button: HTMLElement) => void;
  onPaste?: () => void;
  trailing?: ReactNode;
}) {
  const holiday = holidayName(day);
  const isToday = day === today;
  return (
    <div
      data-day-header={isToday ? "today" : ""}
      className={`flex items-center gap-2 px-2 py-0.5 ${isToday ? "bg-yellow-300 text-gray-900" : "bg-[#82bd8a] text-white"}`}
    >
      <h3 className="min-w-0 flex-1 truncate text-lg leading-8">
        {dayTitle(day)}
        <span data-relative-day="" className="ml-1 text-base">
          {relativeDayLabel(day, today)}
        </span>
        {holiday !== null && <span className="ml-2 text-base">{holiday}</span>}
      </h3>
      <SortSelect sort={sort} onSort={onSort} />
      {onPaste !== undefined && <PasteButton onPaste={onPaste} />}
      <button
        type="button"
        onClick={(e) => onAdd(e.currentTarget)}
        aria-label="予定を追加"
        title="予定を追加"
        className={HEADER_BUTTON_CLASS}
      >
        ＋
      </button>
      {trailing}
    </div>
  );
}
