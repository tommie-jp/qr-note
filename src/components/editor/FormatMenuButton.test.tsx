import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { TextStylePalette } from "./FormatMenuButton";

// 書式メニューの 2 枚目 (docs/132-文字色計画.md §4)。開閉は E2E で見る —
// ここでは升目の中身だけ

const render = (page: "color" | "marker") =>
  renderToStaticMarkup(
    <TextStylePalette page={page} onSelect={() => {}} onBack={() => {}} />,
  );

test("文字の色は 24 升 + 戻る + 外す", () => {
  const html = render("color");
  expect(html.match(/role="menuitem"/g)).toHaveLength(26);
  expect(html).toContain('aria-label="赤"');
  expect(html).toContain("note-color-red");
  expect(html).toContain("色を外す");
});

test("蛍光ペンは 6 升。見本には地の色の class が付く", () => {
  const html = render("marker");
  expect(html.match(/role="menuitem"/g)).toHaveLength(8);
  expect(html).toContain('aria-label="蛍光黄"');
  expect(html).toContain("note-marker-yellow");
  expect(html).toContain("蛍光ペンを外す");
});
