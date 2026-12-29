import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { DayEvent } from "../event/monthLayout";
import { DayRowContent, DoneButton } from "./DayRowParts";

const EVENT: DayEvent = {
  itemId: "a",
  title: "歯医者",
  start: "2026-11-05T01:00:00.000Z",
  end: "2026-11-05T02:00:00.000Z",
  allDay: false,
};
const button = (extra: Partial<DayEvent>) =>
  renderToStaticMarkup(<DoneButton event={{ ...EVENT, ...extra }} onToggle={() => {}} />);

describe("日の一覧の行の印", () => {
  test("済みは緑の丸に ✓", () => {
    const html = button({ done: true });
    expect(html).toContain("✓");
    expect(html).toContain("rounded-full");
    expect(html).toContain("bg-emerald-600");
    expect(html).toContain("未済に戻す");
  });

  test("キャンセルは赤い四角に ✕ (形も色も済みと違う)", () => {
    const html = button({ cancelled: true });
    expect(html).toContain("✕");
    expect(html).not.toContain("✓");
    expect(html).not.toContain("rounded-full");
    expect(html).toContain("bg-red-600");
    expect(html).toContain("歯医者 のキャンセルを取り消す");
  });

  test("キャンセルした予定の題名にも取り消し線を引く", () => {
    expect(renderToStaticMarkup(<DayRowContent event={{ ...EVENT, cancelled: true }} />)).toContain("line-through");
    expect(renderToStaticMarkup(<DayRowContent event={EVENT} />)).not.toContain("line-through");
  });
});
