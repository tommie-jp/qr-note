import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ReloadButton } from "./ReloadButton";

// 静的描画で確かめられるのは形と出し分けのクラスまで。押したときの
// 確認・読み直しは iPhone の PWA で実物を通して確かめる
// (操作を伴うテストの土台を持たない方針。HistoryNav.test.tsx と同じ)
const render = () => renderToStaticMarkup(<ReloadButton />);

test("名前の付いた釦として描く", () => {
  const html = render();
  expect(html).toContain('aria-label="再読み込み"');
  expect(html).toContain('type="button"');
});

// ブラウザには更新ボタンがあるので出さない。PWA (standalone) だけで出す
test("ふだんは隠し、standalone のときだけ出す", () => {
  const html = render();
  expect(html).toMatch(/class="[^"]*\bhidden\b/);
  expect(html).toContain("standalone:flex");
});

test("アイコンは隣の ◀ ▶ と同じ色の SVG で描く", () => {
  const html = render();
  expect(html.match(/<svg/g)?.length).toBe(1);
  expect(html).toContain("text-sky-600");
});
