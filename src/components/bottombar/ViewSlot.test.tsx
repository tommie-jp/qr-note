import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { DEFAULT_LAYOUT_FIELDS, type ListDisplay } from "@/lib/prefs/listDisplay";
import { fieldToggles, ViewSlot } from "./ViewSlot";

// 長押しメニュー (docs/135 §3)。上段はレイアウトの 3 択、下段は行に出す項目
const renderOpen = (display: ListDisplay, disabledFields?: readonly ("img" | "date" | "tags" | "body")[]) =>
  renderToStaticMarkup(
    <ViewSlot
      display={display}
      action={() => {}}
      onDisplayChange={vi.fn()}
      disabledFields={disabledFields}
      open
      onOpen={() => {}}
      onClose={() => {}}
    />,
  );

test("メニューの上段にレイアウトの 3 択、下段に項目のチェック 4 つを出す", () => {
  const html = renderOpen({ view: "list", fields: DEFAULT_LAYOUT_FIELDS });

  expect(html.match(/role="menuitemradio"/g)).toHaveLength(3);
  expect(html.match(/role="menuitemcheckbox"/g)).toHaveLength(4);
  for (const label of ["リスト", "グリッド", "画像", "日付", "タグ", "本文"]) {
    expect(html).toContain(label);
  }
});

test("チェックはいまのレイアウトの項目を映す", () => {
  // 既定のリストは画像だけ、グリッドは画像・タグ・本文
  const list = renderOpen({ view: "list", fields: DEFAULT_LAYOUT_FIELDS });
  const grid = renderOpen({ view: "grid", fields: DEFAULT_LAYOUT_FIELDS });

  expect(list.match(/role="menuitemcheckbox" aria-checked="true"/g)).toHaveLength(1);
  expect(grid.match(/role="menuitemcheckbox" aria-checked="true"/g)).toHaveLength(3);
});

test("項目のチェックは送信しない釦 (押してもメニューを閉じない)", () => {
  const html = renderOpen({ view: "list", fields: DEFAULT_LAYOUT_FIELDS });

  expect(html).toMatch(/<button type="button" role="menuitemcheckbox"/);
});

test("画像表示では項目のチェックを押せなくする", () => {
  const html = renderOpen({ view: "image", fields: DEFAULT_LAYOUT_FIELDS });

  expect(html.match(/role="menuitemcheckbox"[^>]*disabled=""/g)).toHaveLength(4);
  expect(html).toContain("画像表示では使えません");
});

test("押せなくした項目は外れて見え、押せない", () => {
  const fields = { ...DEFAULT_LAYOUT_FIELDS, list: { ...DEFAULT_LAYOUT_FIELDS.list, date: true } };
  const html = renderOpen({ view: "list", fields }, ["date"]);

  expect(html).toMatch(/aria-checked="false" disabled=""[^>]*>.*?日付/);
});

test("レイアウトを送るときに項目が消えないよう、いまの項目を hidden で持ち回す", () => {
  const html = renderOpen({ view: "grid", fields: DEFAULT_LAYOUT_FIELDS });

  expect(html).toContain('name="fields" value="list:img|grid:img.tags.body"');
});

test("チェックを押すと、いまのレイアウトの項目だけを入れ切りした組を渡す", () => {
  const onDisplayChange = vi.fn();
  const toggles = fieldToggles({ view: "grid", fields: DEFAULT_LAYOUT_FIELDS }, onDisplayChange, []);

  toggles.find((toggle) => toggle.key === "date")?.onToggle();

  expect(onDisplayChange).toHaveBeenCalledWith({
    view: "grid",
    fields: {
      list: DEFAULT_LAYOUT_FIELDS.list,
      grid: { ...DEFAULT_LAYOUT_FIELDS.grid, date: true },
    },
  });
});
