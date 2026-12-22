"use client";

import Link from "next/link";
import { activeCalendarTag, calendarTagQuery } from "../event/calendarTags";
import { calendarEntryHref } from "./calendarUrl";

// 月の見出し行のタグの釦 (docs/139 段 2)。「すべて」と設定のタグを並べ、押すとその
// タグの予定だけを出す — 検索式を `#タグ` に差し替えて同じ月のカレンダーを開き直す。
// 選んだタグは式 (URL) が正本で、別の状態は持たない (戻る・読み込み直しでも同じ)

const CHIP = "flex min-h-7 shrink-0 items-center rounded-full border px-3 text-sm whitespace-nowrap";
const CHIP_ON = "border-blue-600 bg-blue-600 text-white";
const CHIP_OFF = "border-gray-300 bg-white text-gray-700 hover:bg-gray-100";

function Chip({ label, href, active }: { label: string; href: string; active: boolean }) {
  return (
    <Link href={href} scroll={false} aria-current={active ? "true" : undefined} className={`${CHIP} ${active ? CHIP_ON : CHIP_OFF}`}>
      {label}
    </Link>
  );
}

export function CalendarTagChips({
  tags,
  query,
  month,
  className,
}: {
  tags: readonly string[];
  query: string;
  month: string;
  className: string;
}) {
  if (tags.length === 0) {
    return null;
  }
  const active = activeCalendarTag(query, tags);
  return (
    <nav aria-label="タグで絞る" data-calendar-tags="" className={`items-center gap-1 ${className}`}>
      <Chip label="すべて" href={calendarEntryHref(calendarTagQuery(null), month)} active={active?.kind === "all"} />
      {tags.map((tag) => (
        <Chip
          key={tag}
          label={tag}
          href={calendarEntryHref(calendarTagQuery(tag), month)}
          active={active?.kind === "tag" && active.tag === tag}
        />
      ))}
    </nav>
  );
}
