"use client";

import type { ReactNode } from "react";
import { PasteIcon } from "@/components/icons";
import { holidayName } from "../event/holidays";
import { relativeDayLabel } from "../event/relativeDay";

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

// 見出しの帯 (SaiSuke2 と同じ緑)。日付の後ろに「(今日)」「(3日前)」など (docs/126 §1-42)。
// onPaste があればペーストの釦を「+」の左に出す (予定をコピーしてあるときだけ。§1-40)
export function DayHeader({
  day,
  today,
  onAdd,
  onPaste,
  trailing,
}: {
  day: string;
  today: string;
  onAdd: (button: HTMLElement) => void;
  onPaste?: () => void;
  trailing?: ReactNode;
}) {
  const holiday = holidayName(day);
  return (
    <div className="flex items-center gap-2 bg-[#82bd8a] px-2 py-0.5 text-white">
      <h3 className="min-w-0 flex-1 truncate text-lg leading-8">
        {dayTitle(day)}
        <span data-relative-day="" className="ml-1 text-base">
          {relativeDayLabel(day, today)}
        </span>
        {holiday !== null && <span className="ml-2 text-base">{holiday}</span>}
      </h3>
      {onPaste !== undefined && (
        <button
          type="button"
          onClick={onPaste}
          aria-label="予定をペースト"
          title="コピーした予定をこの日に貼る"
          className={`${HEADER_BUTTON_CLASS} [&_svg]:size-5`}
        >
          <PasteIcon />
        </button>
      )}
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
