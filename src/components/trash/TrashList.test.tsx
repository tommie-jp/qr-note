import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Item } from "@/generated/prisma/client";
import { legacyListProps, type LegacyRowName } from "@/test/rowViews";

type ViewMode = LegacyRowName | "image";
import { TrashList } from "./TrashList";

const noop = () => {};

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    itemId: "00000000-0000-7000-8000-000000001234",
    memo: "2SC1815",
    title: "2SC1815",
    tags: [],
    props: [],
    taskTodo: 0,
    taskDone: 0,
    createdAt: new Date("2026-07-01T00:00:00Z"),
    updatedAt: new Date("2026-07-01T00:00:00Z"),
    accessedAt: new Date("2026-07-01T00:00:00Z"),
    deletedAt: new Date("2026-07-15T03:04:05Z"),
    publicAt: null,
    offlinePin: false,
    likedAt: null,
    eventStart: null,
    eventEnd: null,
    eventRepeat: null,
    ...overrides,
  };
}

const render = (
  items: Item[],
  view: ViewMode = "compact",
  circuitThumbs?: Record<string, string[]>,
  mathTexts?: Record<string, { title?: string; preview?: string }>,
) =>
  renderToStaticMarkup(
    <TrashList
      items={items}
      {...legacyListProps(view)}
      restoreAction={noop}
      purgeAction={noop}
      emptyTrashAction={noop}
      circuitThumbs={circuitThumbs}
      mathTexts={mathTexts}
    />,
  );

test("各ノートの見出し・削除日時を出す", () => {
  const html = render([makeItem()]);
  expect(html).toContain("2SC1815");
  // 行頭の #番号 は消した。id は UUID で人が読む物ではない (docs/107 §4-4)
  expect(html).not.toContain(">#00000000");
  // JST 固定・ゼロ埋め (03:04:05 UTC = 12:04:05 JST)
  expect(html).toContain("2026/07/15 12:04:05");
});

test("行ごとに復元と永久削除を出す", () => {
  const html = render([makeItem()]);
  expect(html).toContain("復元");
  expect(html).toContain("永久削除");
  expect(html).toContain('value="00000000-0000-7000-8000-000000001234"');
});

test("ゴミ箱が空なら一覧も「空にする」も出さない", () => {
  const html = render([]);
  expect(html).toContain("ゴミ箱は空です");
  expect(html).not.toContain("永久削除");
  expect(html).not.toContain("空にする");
});

test("1 件以上あれば「ゴミ箱を空にする」を出す", () => {
  const html = render([makeItem(), makeItem({ itemId: "00000000-0000-7000-8000-000000004951" })]);
  expect(html).toContain("空にする");
});

// 永久削除が取り返しのつかない操作であることを知らせる
// (docs/12-ゴミ箱計画.md §4)
test("永久削除は元に戻せない注意を出す", () => {
  const html = render([makeItem()]);
  expect(html).toContain("元に戻せません");
});

test("ノートへのリンクを張る (中身を確かめてから消せるように)", () => {
  const html = render([makeItem()]);
  expect(html).toContain('href="/item/00000000-0000-7000-8000-000000001234"');
});

// --- 表示形式 (docs/67-ゴミ箱表示形式計画.md §3) ---
//
// 検索一覧と同じ 3 形式を出す。描画は同じ部品 (ItemRow / ImageMasonry) に
// 委ねるので、ここで確かめるのは「形式ごとに描き分かれていること」と
// 「どの形式でも復元の導線を失わないこと」

test("リスト表示は 1 カラムの一覧 (区切り線で仕切る)", () => {
  const html = render([makeItem()], "compact");
  expect(html).toContain("divide-y");
  expect(html).not.toContain("grid");
});

// グリッド表示は本文プレビュー付きのカードを格子に敷き詰める
test("グリッド表示はカードの格子で、本文プレビューも出す", () => {
  const html = render(
    [makeItem({ memo: "2SC1815\n\nNPN トランジスタ。hFE ランク Y" })],
    "card",
  );
  expect(html).toContain("grid");
  expect(html).not.toContain("divide-y");
  expect(html).toContain("NPN トランジスタ");
  // カードでも行ごとの操作は消えない
  expect(html).toContain("永久削除");
});

const IMAGE_2 = "9f8e7d6c-5b4a-4321-8765-4321fedcba98.webp";
const IMAGE = "0421547b-ee29-4613-a6d4-da0f41f94054.jpg";

test("画像表示は本文の画像をタイルに敷き詰める", () => {
  const html = render(
    [makeItem({ itemId: "00000000-0000-7000-8000-000000000010", memo: `![](/api/images/${IMAGE})` })],
    "image",
  );
  expect(html).toContain(`/api/images/${IMAGE}?thumb=1`);
  expect(html).toContain('href="/item/00000000-0000-7000-8000-000000000010"');
});

// 画像表示のタイルにも ⋮ を出し、そこから復元・永久削除できる (docs/107 §9)。
// 以前は永久削除をタイルの数だけ並べないために操作ごと外していたが、
// 画像表示で消したノートを画像表示のまま戻せなかった
test("画像表示ではタイルごとに ⋮ を出す", () => {
  const html = render(
    [
      makeItem({
        itemId: "00000000-0000-7000-8000-000000000010",
        memo: `![](/api/images/${IMAGE})\n![](/api/images/${IMAGE_2})`,
      }),
    ],
    "image",
  );
  // 名乗りは見出しから作る呼び名 (lib/items/noteName.ts)
  expect(html.match(/aria-label="「2SC1815」の操作"/g)).toHaveLength(2);
  // 永久削除はメニューの中 (確認付き)。タイルに直に並べない
  expect(html).not.toContain(">永久削除<");
  expect(html).not.toContain("ノートを開くか");
  // 「ゴミ箱を空にする」は一覧全体への操作なのでどの形式でも残す
  expect(html).toContain("空にする");
});

// 画像も回路図も無いノートはタイルにならず、画像表示では見えない。
// 黙って消えていると「ゴミ箱から消えた」と読めるので、件数と行き先を言う
test("画像表示でタイルにならないノートがあれば、件数と行き先を言う", () => {
  const html = render(
    [
      makeItem({ itemId: "00000000-0000-7000-8000-000000000010", memo: `![](/api/images/${IMAGE})` }),
      makeItem({ itemId: "00000000-0000-7000-8000-000000000011", memo: "文字だけ" }),
    ],
    "image",
  );
  expect(html).toContain("画像・回路図の無いノート 1 件");
  expect(html).toContain("リスト・グリッド表示");
});

test("画像表示で全部がタイルになれば案内は出さない", () => {
  const html = render(
    [makeItem({ itemId: "00000000-0000-7000-8000-000000000010", memo: `![](/api/images/${IMAGE})` })],
    "image",
  );
  expect(html).not.toContain("画像・回路図の無いノート");
});

// 回路図サムネの中継 (docs/68-一覧回路図サムネ計画.md §5)。
// ゴミ箱でも「消してよいか」の判断材料は検索一覧と同じだけ要る

// 回路図の SVG の hash (docs/124 §1)
const CIRCUIT_SVG = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

test("リスト表示は回路図サムネを行へ降ろす", () => {
  const html = render([makeItem({ itemId: "00000000-0000-7000-8000-000000000010", memo: "RC 回路" })], "compact", {
    "00000000-0000-7000-8000-000000000010": [CIRCUIT_SVG],
  });
  expect(html).toContain("circuit-thumb");
  expect(html).toContain('src="/api/circuits/svg/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"');
});

test("画像表示は回路図サムネを masonry へ降ろす", () => {
  const html = render([makeItem({ itemId: "00000000-0000-7000-8000-000000000010", memo: "RC 回路" })], "image", {
    "00000000-0000-7000-8000-000000000010": [CIRCUIT_SVG],
  });
  expect(html).toContain("circuit-thumb");
  expect(html).toContain('href="/item/00000000-0000-7000-8000-000000000010"');
});

// 数式入りタイトルの中継 (docs/69-一覧数式計画.md)

test("リスト表示は数式 HTML を行へ降ろす", () => {
  const html = render(
    [makeItem({ itemId: "00000000-0000-7000-8000-000000000010", memo: "$E=100$ の回路" })],
    "compact",
    undefined,
    { "00000000-0000-7000-8000-000000000010": { title: '<span class="katex">E=100</span>' } },
  );
  expect(html).toContain('class="katex"');
  expect(html).not.toContain("$E=100$");
});
