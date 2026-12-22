import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { MonthGrid, WeekdayHeader } from "./MonthGrid";

const DAYS = ["2026-12-21", "2026-12-22", "2026-12-23"] as const;
// 土日は並びの位置 (月曜始まり) で決まるので、休日を見るテストは 1 週間を渡す
const WEEK = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"] as const;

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

describe("月のマス目のカーソルの日", () => {
  test("選んだ日はマス全体を薄い黄で塗る (今日の赤い枠とは別の見た目)", () => {
    const html = render("2026-12-21");

    expect(cellOf(html, "2026-12-21")).toMatch(/class="[^"]*\bbg-yellow-100\b/);
    expect(cellOf(html, "2026-12-21")).not.toContain("data-today-frame");
    expect(cellOf(html, "2026-12-23")).not.toMatch(/class="[^"]*\bbg-yellow-100\b/);
  });

  test("休日を選んでも黄で塗る (休日のピンクより選択を優先する)", () => {
    const html = renderToStaticMarkup(
      <MonthGrid
        month="2026-12"
        days={WEEK}
        byDay={new Map()}
        today="2026-12-22"
        selected="2026-12-27"
        onSelect={() => {}}
      />,
    );

    expect(cellOf(html, "2026-12-27")).toMatch(/class="[^"]*\bbg-yellow-100\b/);
    expect(cellOf(html, "2026-12-27")).not.toContain("bg-pink-50");
    expect(cellOf(html, "2026-12-26")).toContain("bg-pink-50");
  });

  test("今日を選ぶと、赤い枠と黄の塗りの両方が出る", () => {
    const html = render("2026-12-22");

    expect(cellOf(html, "2026-12-22")).toContain("data-today-frame");
    expect(cellOf(html, "2026-12-22")).toMatch(/class="[^"]*\bbg-yellow-100\b/);
  });
});

describe("曜日の行の今日", () => {
  function markedWeekdays(today: string): string[] {
    const html = renderToStaticMarkup(<WeekdayHeader days={WEEK} today={today} />);
    return [...html.matchAll(/<div data-today-weekday=""[^>]*>([^<]+)</g)].map((m) => m[1]);
  }

  test("今日の曜日だけに印を付ける", () => {
    expect(markedWeekdays("2026-12-21")).toEqual(["月"]);
    expect(markedWeekdays("2026-12-27")).toEqual(["日"]);
  });

  test("今日がマス目に無い月では、どの曜日にも付けない", () => {
    expect(markedWeekdays("2027-02-01")).toEqual([]);
  });
});
