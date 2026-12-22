"use client";

import { useState } from "react";
import { isCalendarTagTooLong, MAX_CALENDAR_TAG_LENGTH, MAX_CALENDAR_TAGS, normalizeCalendarTag } from "../event/calendarTags";

// カレンダーの設定の「タグのボタン」(docs/139 段 2)。月の見出し行に釦で並べるタグを
// 足す・消す・上下に動かす。並びがそのまま釦の順

const SMALL_BUTTON =
  "flex size-8 shrink-0 items-center justify-center rounded text-gray-700 hover:bg-gray-100 disabled:opacity-30";

// 足す前に確かめる。足せなければ知らせる文
function addError(input: string, tags: readonly string[]): string | null {
  const tag = normalizeCalendarTag(input);
  if (tag === null) {
    return "タグにできない文字です (空白は使えません。#予定 は足せません)";
  }
  if (isCalendarTagTooLong(tag)) {
    return `タグは ${MAX_CALENDAR_TAG_LENGTH} 文字までです`;
  }
  if (tags.includes(tag)) {
    return `#${tag} はもうあります`;
  }
  return tags.length >= MAX_CALENDAR_TAGS ? `タグは ${MAX_CALENDAR_TAGS} 個までです` : null;
}

function moved(tags: readonly string[], index: number, delta: -1 | 1): string[] {
  const next = [...tags];
  [next[index], next[index + delta]] = [next[index + delta], next[index]];
  return next;
}

// 並べたタグの 1 行 (↑ ↓ ×)
function TagRow({
  tag,
  index,
  count,
  onChange,
  tags,
}: {
  tag: string;
  index: number;
  count: number;
  tags: readonly string[];
  onChange: (tags: string[]) => void;
}) {
  return (
    <li className="flex items-center gap-1">
      <span className="min-w-0 flex-1 truncate">#{tag}</span>
      <button type="button" aria-label={`#${tag} を上へ`} disabled={index === 0} onClick={() => onChange(moved(tags, index, -1))} className={SMALL_BUTTON}>
        ↑
      </button>
      <button type="button" aria-label={`#${tag} を下へ`} disabled={index === count - 1} onClick={() => onChange(moved(tags, index, 1))} className={SMALL_BUTTON}>
        ↓
      </button>
      <button type="button" aria-label={`#${tag} を外す`} onClick={() => onChange(tags.filter((t) => t !== tag))} className={SMALL_BUTTON}>
        ×
      </button>
    </li>
  );
}

export function CalendarTagFields({ tags, onChange }: { tags: readonly string[]; onChange: (tags: string[]) => void }) {
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = () => {
    const message = addError(input, tags);
    setError(message);
    const tag = normalizeCalendarTag(input);
    if (message === null && tag !== null) {
      onChange([...tags, tag]);
      setInput("");
    }
  };
  return (
    <fieldset className="space-y-1" data-calendar-tag-fields="">
      <legend className="text-gray-600">タグのボタン (押すとそのタグの予定だけ)</legend>
      {tags.length > 0 && (
        <ul className="space-y-0.5">
          {tags.map((tag, index) => (
            <TagRow key={tag} tag={tag} index={index} count={tags.length} tags={tags} onChange={onChange} />
          ))}
        </ul>
      )}
      <div className="flex gap-1">
        <input
          type="text"
          value={input}
          aria-label="足すタグ"
          placeholder="例: 仕事"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add();
            }
          }}
          className="min-h-9 min-w-0 flex-1 rounded border border-gray-300 px-2"
        />
        <button type="button" onClick={add} className="min-h-9 rounded border border-gray-300 px-3 text-gray-800 hover:bg-gray-50">
          追加
        </button>
      </div>
      {error !== null && (
        <p role="alert" className="text-yellow-800">
          {error}
        </p>
      )}
    </fieldset>
  );
}
