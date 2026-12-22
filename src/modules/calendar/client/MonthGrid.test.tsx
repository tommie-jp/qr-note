import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { MonthGrid } from "./MonthGrid";

const DAYS = ["2026-12-21", "2026-12-22", "2026-12-23"] as const;

// マスの <button> から閉じタグまで (中に <button> は入れ子にならない)
function cellOf(html: string, day: string): string {
  const match = html.match(new RegExp(`<button[^>]*data-day="${day}"[\\s\\S]*?</button>`));
  if (match === null) {
    throw new Error(`${day} のマスがありません`);
  }
  return match[0];
}

function render(selected: string | null): string {
  return renderToStaticMarkup(
    <MonthGrid
      month="2026-12"
      days={DAYS}
      byDay={new Map()}
      today="2026-12-22"
      selected={selected}
      onSelect={() => {}}
    />,
  );
}

describe("月のマス目の今日", () => {
  test("今日のマスは全体を赤い枠で囲む", () => {
    const html = render(null);

    expect(cellOf(html, "2026-12-22")).toContain("data-today-frame");
    expect(cellOf(html, "2026-12-21")).not.toContain("data-today-frame");
    expect(cellOf(html, "2026-12-23")).not.toContain("data-today-frame");
  });

  test("今日を選んで日付の帯が黄になっても、枠は残る", () => {
    const html = render("2026-12-22");

    expect(cellOf(html, "2026-12-22")).toContain("data-today-frame");
  });
});
