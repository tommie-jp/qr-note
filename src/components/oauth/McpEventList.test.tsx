import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { McpEventList, type McpEventView } from "./McpEventList";

const event: McpEventView = {
  id: "1",
  time: "2026/12/23 08:00:00",
  label: "呼び出し",
  tool: "ノートに書き足す",
  failed: false,
  pending: false,
  clientName: "Claude",
  source: "Claude のサーバ (Anthropic)",
  ip: "160.79.104.10",
  note: { itemId: "01a2a001-5cf7-7329-b695-6353f3bdf654", title: "RC フィルタ" },
  detail: null,
  count: 1,
};

test("日時・接続・IP・ノートと履歴へのリンクを出す", () => {
  const html = renderToStaticMarkup(<McpEventList events={[event]} />);

  for (const text of ["2026/12/23 08:00:00", "ノートに書き足す", "Claude", "160.79.104.10", "RC フィルタ"]) {
    expect(html).toContain(text);
  }
  expect(html).toContain('href="/item/01a2a001-5cf7-7329-b695-6353f3bdf654"');
  expect(html).toContain('href="/item/01a2a001-5cf7-7329-b695-6353f3bdf654/history"');
  expect(html).not.toContain("失敗");
});

test("失敗と回数と理由を出す", () => {
  const html = renderToStaticMarkup(
    <McpEventList events={[{ ...event, failed: true, note: null, detail: "読み取り専用のため断りました", count: 7 }]} />,
  );

  expect(html).toContain("失敗");
  expect(html).toContain("読み取り専用のため断りました");
  expect(html).toContain("7 回");
});

test("読めなかったときはそう言う", () => {
  expect(renderToStaticMarkup(<McpEventList events={null} />)).toContain("読めませんでした");
});

test("何も無ければそう言う", () => {
  expect(renderToStaticMarkup(<McpEventList events={[]} />)).toContain("記録はありません");
});
