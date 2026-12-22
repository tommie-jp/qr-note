import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { Item } from "@/generated/prisma/client";
import { attachSecret } from "./attachSecret";
import { EventContentButton, EventContentPanel, useEventContent } from "./EventContent";

vi.mock("./saveMemo", () => ({ putMemo: async () => ({ kind: "error", message: "通信できませんでした" }) }));
vi.mock("@/lib/client/noteStore", () => ({ noteCache: { load: vi.fn() } }));

// SecretDialog は next/dynamic で開くまで読まない (SecretBlock.test.tsx と同じ)
vi.mock("next/dynamic", () => import("@/test/dynamicStub"));

const NAME = "0193f2c4-1111-7222-8333-944445555666";
const WITH_SECRET = `# 通院\n\n![予定の内容](/api/secrets/${NAME})\n`;
const WRITE = "内容を暗号化";
const DECRYPT = "復号化";

// フォームは釦を「保存」の行に、欄をフォームの下に置く
function Harness({ item, saving }: { item: Item | null; saving?: boolean }) {
  const content = useEventContent("item-1", item);
  return (
    <>
      <EventContentButton content={content} saving={saving} />
      <EventContentPanel content={content} />
    </>
  );
}

const render = (memo: string | null, deletedAt: Date | null = null, saving = false) =>
  renderToStaticMarkup(
    <Harness saving={saving} item={memo === null ? null : ({ itemId: "item-1", memo, deletedAt, updatedAt: new Date() } as Item)} />,
  );

// 中身は「復号化」を押すまで出さない。欄を出すと浮かせたフォームが高くなり、下に隠れる
test("内容がある予定には「復号化」の釦を出し、「内容を暗号化」は出さない", () => {
  const html = render(WITH_SECRET);

  expect(html).toContain(DECRYPT);
  expect(html).not.toContain(WRITE);
  expect(html).not.toContain("<section");
});

test("内容が無い予定には「内容を暗号化」の釦だけを出す", () => {
  const html = render("# 通院\n");

  expect(html).toContain(WRITE);
  expect(html).not.toContain(DECRYPT);
  expect(html).not.toContain("<section");
});

test("平文の本文は出さない", () => {
  expect(render("# 通院\n\n平文のメモ\n")).not.toContain("平文のメモ");
});

test("ゴミ箱の予定は、復号化できるが足せない", () => {
  expect(render(WITH_SECRET, new Date())).toContain(DECRYPT);
  expect(render("# 通院\n", new Date())).toBe("");
});

// 保存が終わると浮かせたフォームは閉じる。その前に入力欄を開くと、打った文が消える
test("予定を保存している間は押せない", () => {
  expect(render("# 通院\n")).not.toContain('disabled=""');
  expect(render("# 通院\n", null, true)).toContain('disabled=""');
});

test("まだ追加していない予定には何も出さない", () => {
  expect(render(null)).toBe("");
});

test("付け損ねた後にフォームを作り直しても、付け直せる", async () => {
  await attachSecret("item-1", { memo: "# 通院\n", updatedAt: new Date() } as Item, "予定の内容", NAME);

  const html = render("# 通院\n");

  expect(html).toContain("通信できませんでした");
  expect(html).toContain("もう一度付ける");
});
