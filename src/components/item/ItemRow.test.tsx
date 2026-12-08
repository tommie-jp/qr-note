import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Item } from "@/generated/prisma/client";
import { ImageViewerProvider } from "../imageviewer/ImageViewerProvider";
import { PaneModeProvider } from "../panes/PaneModeProvider";
import { ItemRow } from "./ItemRow";
import { ROW_SIZE_OF, ROW_VIEW, type LegacyRowName as RowViewMode } from "@/test/rowViews";

const IMAGE = "0421547b-ee29-4613-a6d4-da0f41f94054.jpg";

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    itemId: "00000000-0000-7000-8000-000000000001",
    memo: "",
    title: "",
    tags: [],
    props: [],
    taskTodo: 0,
    taskDone: 0,
    createdAt: new Date("2024-01-01T00:00:00Z"),
    updatedAt: new Date("2024-01-01T00:00:00Z"),
    accessedAt: new Date("2024-01-01T00:00:00Z"),
    deletedAt: null,
    publicAt: null,
    offlinePin: false,
    likedAt: null,
    eventStart: null,
    eventEnd: null,
    eventRepeat: null,
    ...overrides,
  };
}

const renderRowNode = (
  item: Item,
  checkbox?: React.ReactNode,
  view: RowViewMode = "compact",
) => (
  <ul>
    <ItemRow
      item={item}
      href={`/item/${item.itemId}`}
      checkbox={checkbox}
      view={ROW_VIEW[view]}
    />
  </ul>
);

const renderRow = (
  item: Item,
  checkbox?: React.ReactNode,
  view: RowViewMode = "compact",
) => renderToStaticMarkup(renderRowNode(item, checkbox, view));

test("要約をアイテム詳細へのリンクにする", () => {
  const html = renderRow(
    makeItem({ itemId: "00000000-0000-7000-8000-000000004951", memo: "BJT NPN 2SC2712-Y LY SMD" }),
  );
  expect(html).toContain('href="/item/00000000-0000-7000-8000-000000004951"');
  expect(html).toContain("BJT NPN 2SC2712-Y LY SMD");
});

// 行頭の #番号 は消した (docs/107 §4-4)。id は UUID で人が読む物ではない
test("行頭に #番号 や id を出さない", () => {
  const html = renderRow(
    makeItem({ itemId: "00000000-0000-7000-8000-000000004951", memo: "BJT NPN" }),
  );
  expect(html).not.toContain("#00000000");
  expect(html).not.toContain(">00000000-0000-7000-8000-000000004951<");
});

test("大表示はタグを青いタグ検索リンクとして表示する", () => {
  const html = renderRow(
    makeItem({ itemId: "00000000-0000-7000-8000-000000004951", memo: "2SC2712 #bjt #npn", tags: ["bjt", "npn"] }),
    undefined,
    "card",
  );
  expect(html).toContain('href="/?q=%23bjt"');
  expect(html).toContain('href="/?q=%23npn"');
  expect(html).toContain("text-blue-700");
});

// 小は 1 ノート 1 行に詰める (docs/86 §4-7)。タグは大表示・ノート本体・
// フォルダーペインで見られるので、いちばん密な表示からは落とす
test("小表示はタグを出さない (1 行に詰める)", () => {
  const html = renderRow(
    makeItem({ itemId: "00000000-0000-7000-8000-000000004951", memo: "2SC2712 #bjt", tags: ["bjt"] }),
  );
  expect(html).not.toContain("/?q=%23");
});

test("タグのないアイテムはタグ行を出さない", () => {
  const html = renderRow(
    makeItem({ itemId: "00000000-0000-7000-8000-000000000100", memo: "メモだけ", tags: [] }),
    undefined,
    "card",
  );
  expect(html).not.toContain("/?q=%23");
});

test("本文が URL だけのアイテムは URL を見出しに出す", () => {
  const html = renderRow(
    makeItem({ itemId: "00000000-0000-7000-8000-000000000007", memo: "https://example.com/x" }),
  );
  expect(html).toContain("https://example.com/x");
});

test("checkbox スロットを渡すと行の中に描画する", () => {
  const html = renderRow(
    makeItem({ itemId: "00000000-0000-7000-8000-000000000005" }),
    <input type="checkbox" name="itemId" value="00000000-0000-7000-8000-000000000005" />,
  );
  expect(html).toContain('type="checkbox"');
  expect(html).toContain('value="00000000-0000-7000-8000-000000000005"');
});

// 枠内どこでも押せる (stretched link)

test("枠全体をノートへの当たり判定にする", () => {
  // タイトルの文字の上だけでなく、枠のどこを押しても開く
  const html = renderRow(makeItem({ itemId: "00000000-0000-7000-8000-000000004951", memo: "BJT NPN" }));
  expect(html).toContain("after:absolute");
  expect(html).toContain("after:inset-0");
});

test("カード表示でも枠全体を当たり判定にする", () => {
  const html = renderRow(makeItem({ itemId: "00000000-0000-7000-8000-000000004951" }), undefined, "card");
  expect(html).toContain("after:inset-0");
});

test("当たり判定はリンクのまま広げる (中クリック・URL コピーを壊さない)", () => {
  // 行を <a> で包むとタグ (別の行き先) が入れ子になり HTML として不正。
  // ::after で広げるので href を持った本物のリンクが 1 つ残る
  const html = renderRow(makeItem({ itemId: "00000000-0000-7000-8000-000000004951" }));
  expect(html).toContain('href="/item/00000000-0000-7000-8000-000000004951"');
});

test("タグは枠の当たり判定より前に出す (タグ検索へ行ける)", () => {
  // z-10 が無いと、タグを押してもノートが開いてしまう
  const html = renderRow(
    makeItem({ itemId: "00000000-0000-7000-8000-000000004951", memo: "#bjt", tags: ["bjt"] }),
    undefined,
    "card",
  );
  expect(html).toContain("relative z-10");
  expect(html).toContain('href="/?q=%23bjt"');
});

test("選択モードでは枠全体の当たり判定を敷かない", () => {
  // 膜がチェックボックスを覆って押せなくなるうえ、選んでいる最中に
  // 枠へ触れるたびノートへ飛んでしまう
  const html = renderRow(
    makeItem({ itemId: "00000000-0000-7000-8000-000000000005" }),
    <input type="checkbox" name="itemId" value="00000000-0000-7000-8000-000000000005" />,
  );
  expect(html).not.toContain("after:inset-0");
  expect(html).toContain('type="checkbox"');
});

// サムネ (docs/23-検索結果表示モード計画.md §2)

test("本文に画像があれば縮小版をサムネとして出す", () => {
  // ?thumb=1 でないと原寸 (数 MB) が 20 枚並ぶ
  const html = renderRow(
    makeItem({ memo: `写真\n![](/api/images/${IMAGE})` }),
  );
  // 末尾にキャッシュバスターの版 (&v=N) が付く (images/memoImages.ts の thumbUrl)。
  // HTML 属性なので & は &amp; にエスケープされる (ブラウザは & に戻す)
  expect(html).toContain(`src="/api/images/${IMAGE}?thumb=1&amp;v=`);
});

test("サムネは遅延読み込みし、届く前から場所を取る", () => {
  // width/height が無いと、画像が届いた瞬間に行が飛び跳ねる
  const html = renderRow(makeItem({ memo: `写真\n![](/api/images/${IMAGE})` }));
  expect(html).toContain('loading="lazy"');
  // 小は 1 行ぶんの高さ (中は 2 行ぶんの 40px)
  expect(html).toContain('width="24"');
});

test("中表示のサムネは 2 行分の大きさで出す", () => {
  const html = renderRow(
    makeItem({ memo: `写真\n![](/api/images/${IMAGE})` }),
    undefined,
    "medium",
  );
  expect(html).toContain('width="40"');
  expect(html).toContain("size-10");
});

test("カード表示のサムネは 5 行分の大きさで出す", () => {
  const html = renderRow(
    makeItem({ memo: `写真\n![](/api/images/${IMAGE})` }),
    undefined,
    "card",
  );
  expect(html).toContain('width="96"');
  expect(html).toContain("size-24");
});

test("サムネの alt は空 (すぐ左のタイトルが説明している)", () => {
  const html = renderRow(makeItem({ memo: `写真\n![代替](/api/images/${IMAGE})` }));
  expect(html).toContain('alt=""');
});

test("画像のないノートは img を出さない", () => {
  expect(renderRow(makeItem({ memo: "画像なし" }))).not.toContain("<img");
});

// 回路図サムネ (docs/68-一覧回路図サムネ計画.md §3)

// 回路図の SVG の hash (docs/124 §1)
const CIRCUIT_SVG = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

const renderCircuitRow = (item: Item, view: RowViewMode = "compact") =>
  renderToStaticMarkup(
    <ul>
      <ItemRow
        item={item}
        href={`/item/${item.itemId}`}
        view={ROW_VIEW[view]}
        circuitThumb={CIRCUIT_SVG}
      />
    </ul>,
  );

test("画像が無ければ回路図をサムネに出す (SVG は口から引く)", () => {
  const html = renderCircuitRow(makeItem({ memo: "RC 回路" }));
  expect(html).toContain("circuit-thumb");
  // SVG は DOM に展開せず、口の URL の <img> で出す (docs/122 §10-2・docs/124 §1)。
  // 行の大きさでは図の文字が読めないので、SVG の文字の配置を払う意味が無い
  expect(html).toContain('<img');
  expect(html).toContain('src="/api/circuits/svg/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"');
  expect(html).not.toContain('<path d="M0 0h10"/>');
  // 小表示は画像サムネと同じ 1 行分の枠
  expect(html).toContain("size-6");
});

test("カード表示の回路図サムネは 5 行分の枠で出す", () => {
  const html = renderCircuitRow(makeItem({ memo: "RC 回路" }), "card");
  expect(html).toContain("circuit-thumb");
  expect(html).toContain("size-24");
});

test("画像があれば画像を優先し、回路図サムネは出さない", () => {
  const html = renderCircuitRow(
    makeItem({ memo: `写真\n![](/api/images/${IMAGE})` }),
  );
  expect(html).toContain(`src="/api/images/${IMAGE}?thumb=1`);
  expect(html).not.toContain("circuit-thumb");
});

test("回路図サムネは装飾扱い (タイトルが説明する)", () => {
  const html = renderCircuitRow(makeItem({ memo: "RC 回路" }));
  expect(html).toMatch(/<img[^>]*alt=""[^>]*class="circuit-thumb/);
});

test("SVG を渡さなければ回路図サムネの枠ごと出ない", () => {
  const html = renderRow(makeItem({ memo: "RC 回路" }));
  expect(html).not.toContain("circuit-thumb");
});

// ノート全体プレビュー (docs/71-一覧ノートプレビュー計画.md)

const NOTE_PREVIEW = <div data-testid="preview">縮小した本文</div>;

const renderPreviewRow = (item: Item, view: RowViewMode = "compact") =>
  renderToStaticMarkup(
    <ul>
      <ItemRow
        item={item}
        href={`/item/${item.itemId}`}
        view={ROW_VIEW[view]}
        notePreview={NOTE_PREVIEW}
      />
    </ul>,
  );

test("画像も回路図も無ければノート全体プレビューを縮小枠で出す", () => {
  const html = renderPreviewRow(makeItem({ memo: "文字だけのノート" }));
  expect(html).toContain("note-preview");
  expect(html).toContain("縮小した本文");
  // 小表示は画像サムネと同じ 1 行分の枠。キャンバス 10rem × 0.15 = 1.5rem
  expect(html).toContain("size-6");
  expect(html).toContain("h-40 w-40");
  expect(html).toContain("scale-[0.15]");
});

test("中表示のプレビューは 2 行分の枠 (10rem × 0.25 = 2.5rem)", () => {
  const html = renderPreviewRow(makeItem({ memo: "文字だけ" }), "medium");
  expect(html).toContain("size-10");
  expect(html).toContain("scale-[0.25]");
});

test("カード表示のプレビューは 5 行分の枠で出す (20rem × 0.3 = 6rem)", () => {
  const html = renderPreviewRow(makeItem({ memo: "文字だけ" }), "card");
  expect(html).toContain("size-24");
  expect(html).toContain("h-80 w-80");
  expect(html).toContain("scale-[0.3]");
});

test("プレビューの枠は装飾扱いで、押す・フォーカスの経路を塞ぐ", () => {
  // 中身は本文の縮小描画 (リンク風の文字などが入る)。膜の下で押せる物を
  // 作らないよう aria-hidden + inert + pointer-events-none の三重で守る
  const html = renderPreviewRow(makeItem({ memo: "文字だけ" }));
  expect(html).toContain('aria-hidden="true"');
  expect(html).toContain("inert");
  expect(html).toContain("pointer-events-none");
});

test("画像があれば画像を優先し、プレビューは出さない", () => {
  const html = renderPreviewRow(
    makeItem({ memo: `写真\n![](/api/images/${IMAGE})` }),
  );
  expect(html).toContain(`src="/api/images/${IMAGE}?thumb=1`);
  expect(html).not.toContain("note-preview");
});

test("回路図サムネがあれば回路図を優先し、プレビューは出さない", () => {
  const html = renderToStaticMarkup(
    <ul>
      <ItemRow
        item={makeItem({ memo: "RC 回路" })}
        href="/item/00000000-0000-7000-8000-000000000001"
        circuitThumb={CIRCUIT_SVG}
        notePreview={NOTE_PREVIEW}
      />
    </ul>,
  );
  expect(html).toContain("circuit-thumb");
  expect(html).not.toContain("note-preview");
});

test("notePreview を渡さなければ枠ごと出ない (今までどおり文字だけ)", () => {
  const html = renderRow(makeItem({ memo: "文字だけのノート" }));
  expect(html).not.toContain("note-preview");
});

// カード表示の本文プレビュー (docs/23-検索結果表示モード計画.md §3)

test("カード表示は本文プレビューを 3 行の枠で出す", () => {
  const html = renderRow(
    makeItem({ memo: "USB充電器\n#usb\n出力は 5V 3A" }),
    undefined,
    "card",
  );
  expect(html).toContain("出力は 5V 3A");
  // 行数は CSS が決める (Markdown の 1 行は折り返して 2 行にもなる)
  expect(html).toContain("line-clamp-3");
});

test("小表示は本文プレビューを出さない (2 行に収める)", () => {
  const html = renderRow(
    makeItem({ memo: "USB充電器\n#usb\n出力は 5V 3A" }),
    undefined,
    "compact",
  );
  expect(html).toContain("USB充電器");
  expect(html).not.toContain("出力は 5V 3A");
});

test("本文が URL 1 行のノートはサムネを持たない", () => {
  const html = renderRow(
    makeItem({ memo: "https://example.com/x" }),
    undefined,
    "card",
  );
  expect(html).toContain("https://example.com/x");
  expect(html).not.toContain("<img");
});

// スワイプ削除 (docs/43-スワイプ削除計画.md §7)

const noop = () => {};

// スワイプ削除の袋。削除後の戻り先 (searchState) は袋の中で必須
const SWIPE = {
  trashAction: noop,
  searchState: { q: "", page: 1, sort: "updated" },
  isOpen: false,
  onOpenChange: noop,
};

const renderSwipeRow = (item: Item, view: RowViewMode = "compact") =>
  renderToStaticMarkup(
    <ul>
      <ItemRow
        item={item}
        href={`/item/${item.itemId}`}
        view={ROW_VIEW[view]}
        swipe={SWIPE}
      />
    </ul>,
  );

test("小表示でスワイプ有効なら削除ボタンを背面に持つ", () => {
  const html = renderSwipeRow(makeItem({ itemId: "00000000-0000-7000-8000-000000000042" }));
  expect(html).toContain("削除");
  expect(html).toContain('aria-label="無題のノートを削除"');
});

// 読み上げの名乗りは見出しから作る呼び名 (lib/items/noteName.ts)
test("削除ボタンは見出しで名乗る", () => {
  const html = renderSwipeRow(
    makeItem({ itemId: "00000000-0000-7000-8000-000000000042", memo: "抵抗", title: "抵抗" }),
  );
  expect(html).toContain('aria-label="「抵抗」を削除"');
});

test("スワイプ props を渡さなければ削除ボタンは出ない", () => {
  const html = renderRow(makeItem({ itemId: "00000000-0000-7000-8000-000000000042" }));
  expect(html).not.toContain('aria-label="無題のノートを削除"');
});

test("選択モード (checkbox) ではスワイプを有効にしない", () => {
  const html = renderToStaticMarkup(
    <ul>
      <ItemRow
        item={makeItem({ itemId: "00000000-0000-7000-8000-000000000042" })}
        href="/item/00000000-0000-7000-8000-000000000042"
        checkbox={<input type="checkbox" name="itemId" value="00000000-0000-7000-8000-000000000042" />}
        swipe={SWIPE}
      />
    </ul>,
  );
  expect(html).not.toContain('aria-label="無題のノートを削除"');
  expect(html).toContain('type="checkbox"');
});

test("カード表示でもスワイプ有効なら削除ボタンを持つ", () => {
  const html = renderSwipeRow(makeItem({ itemId: "00000000-0000-7000-8000-000000000042" }), "card");
  expect(html).toContain('aria-label="無題のノートを削除"');
});

test("カードのスワイプ行は枠 (rounded border) を残す", () => {
  // 枠クラスは ItemRow が持って渡す。SwipeToTrashRow の li に乗る (docs/43 §9-2)
  const html = renderSwipeRow(makeItem({ itemId: "00000000-0000-7000-8000-000000000042" }), "card");
  expect(html).toContain("rounded");
  expect(html).toContain("border-gray-200");
});

// 画面外の行のスタイル・レイアウト・描画を飛ばす (docs/122 §10-2)。
// 見積もりの高さは rem で持ち、文字サイズの倍率 (root の rem) に追随させる
test("スワイプ行は画面外で描画を飛ばし、見積もりの高さを持つ", () => {
  const item = makeItem({ itemId: "00000000-0000-7000-8000-000000000042" });
  const compact = renderSwipeRow(item);
  expect(compact).toContain("[content-visibility:auto]");
  expect(compact).toContain("[contain-intrinsic-size:auto_2.25rem]");
  // 中は小と同じ部品で描くが、タグの行のぶん高い
  expect(renderSwipeRow(item, "medium")).toContain("[contain-intrinsic-size:auto_3.5rem]");
  expect(renderSwipeRow(item, "card")).toContain("[contain-intrinsic-size:auto_7.5rem]");
});

// 素の li は overflow-hidden を持たない (小表示)。付けると描画の切り取りが
// 新たに生まれ、行の外へはみ出すフォーカスの輪が切れる
test("選択モードの素の行には描画の省略を付けない", () => {
  const html = renderToStaticMarkup(
    <ul>
      <ItemRow
        item={makeItem({ itemId: "00000000-0000-7000-8000-000000000042" })}
        href="/item/00000000-0000-7000-8000-000000000042"
        checkbox={<input type="checkbox" name="itemId" value="00000000-0000-7000-8000-000000000042" />}
        swipe={SWIPE}
      />
    </ul>,
  );
  expect(html).not.toContain("content-visibility");
});

test("カードでも選択モードならスワイプを有効にしない", () => {
  const html = renderToStaticMarkup(
    <ul>
      <ItemRow
        item={makeItem({ itemId: "00000000-0000-7000-8000-000000000042" })}
        href="/item/00000000-0000-7000-8000-000000000042"
        view={ROW_VIEW.card}
        checkbox={<input type="checkbox" name="itemId" value="00000000-0000-7000-8000-000000000042" />}
        swipe={SWIPE}
      />
    </ul>,
  );
  expect(html).not.toContain('aria-label="無題のノートを削除"');
  expect(html).toContain('type="checkbox"');
  // 枠は今までどおり残る
  expect(html).toContain("rounded");
});

// 見出しが空でも文字を置く。**当たり判定のため** — 見出しのリンクは
// stretched link の基準なので、中身が空だと箱ごと高さ 0 になり、行のどこを
// 押してもノートが開かなくなる (画像だけのノート、ゴミ箱の空ノート)
test("見出しが空のノートでも代わりの文字を置く", () => {
  const html = renderRow(makeItem({ itemId: "00000000-0000-7000-8000-000000000042", memo: "" }));
  expect(html).toContain("(空のノート)");
});

// 補助行 (ゴミ箱の削除日時と復元 / 永久削除)。膜の下に居るとボタンを押しても
// ノートが開いてしまうので、必ず relative z-10 で包んで出す
test("footer は stretched link の膜より前に出す", () => {
  const html = renderToStaticMarkup(
    <ul>
      <ItemRow
        item={makeItem({ itemId: "00000000-0000-7000-8000-000000000042" })}
        href="/item/00000000-0000-7000-8000-000000000042"
        footer={<button type="button">復元</button>}
      />
    </ul>,
  );
  expect(html).toContain("復元");
  expect(html).toContain("relative z-10");
});

// 数式入りタイトル/プレビュー (docs/69-一覧数式計画.md)。
// HTML はサーバ (markdown/mathText.ts) が KaTeX+エスケープ済みで降ろす前提

const MATH_HTML = '<span class="katex">E=100</span>';

test("mathTitle があればタイトルを KaTeX の HTML で出す", () => {
  const html = renderToStaticMarkup(
    <ul>
      <ItemRow
        item={makeItem({ memo: "$E=100$ の回路" })}
        href="/item/00000000-0000-7000-8000-000000000001"
        mathTitle={MATH_HTML}
      />
    </ul>,
  );
  expect(html).toContain('class="katex"');
  expect(html).not.toContain("$E=100$");
});

test("mathPreview があればカードの本文プレビューを KaTeX の HTML で出す", () => {
  const html = renderToStaticMarkup(
    <ul>
      <ItemRow
        item={makeItem({ memo: "タイトル\n定常状態では $I=E/R$ になる" })}
        href="/item/00000000-0000-7000-8000-000000000001"
        view={ROW_VIEW.card}
        mathPreview={MATH_HTML}
      />
    </ul>,
  );
  expect(html).toContain('class="katex"');
  expect(html).not.toContain("$I=E/R$");
});

test("math props が無ければ今までどおりプレーンテキスト", () => {
  const html = renderRow(makeItem({ memo: "$E=100$ の回路" }));
  expect(html).toContain("$E=100$ の回路");
  expect(html).not.toContain("katex");
});

// 行の動画のサムネは、画像と同じくビューアで開く釦になる (docs/117 §8-6)。
// 釦には PC のホバーで出るゴミ箱の釦を退かせる印 (data-row-thumb) も付く
const VIDEO = "2232f915-45fe-4121-836f-0fa6bbd9c4dc.mp4";

const renderInViewer = (item: Item, checkbox?: React.ReactNode, view: RowViewMode = "compact") =>
  renderToStaticMarkup(
    <PaneModeProvider mode="3">
      <ImageViewerProvider>{renderRowNode(item, checkbox, view)}</ImageViewerProvider>
    </PaneModeProvider>,
  );

test.each(["compact", "medium", "card"] as const)(
  "%s 表示の動画のサムネは、ビューアで再生する釦で、釦を退かせる印が付く",
  (view) => {
    const html = renderInViewer(makeItem({ memo: `録画\n![録画](/api/images/${VIDEO})` }), undefined, view);
    expect(html).toContain(`data-viewer-image="${VIDEO}"`);
    expect(html).toContain('aria-label="動画を再生"');
    expect(html).toContain(`data-row-thumb="${ROW_SIZE_OF[view]}"`);
  },
);

test("選択モードの行の動画のサムネは釦にも印にもしない (押せば選択)", () => {
  const html = renderInViewer(
    makeItem({ memo: `録画\n![録画](/api/images/${VIDEO})` }),
    <input type="checkbox" />,
  );
  expect(html).not.toContain("data-viewer-image");
  expect(html).not.toContain("data-row-thumb");
});

// 押した瞬間に読み込み中の器へ題を出す印 (docs/86 §4-18)。読み上げ用の
// 鉤括弧付きの呼び名ではなく、生の題を持たせる
test.each<RowViewMode>(["compact", "card"])(
  "ノートを開くリンクは生の題を data-note-title に持つ (%s)",
  (view) => {
    const html = renderRow(makeItem({ title: "  回路のメモ " }), undefined, view);
    expect(html).toContain('data-note-title="回路のメモ"');
  },
);

test("題の無いノートには印を付けない (器は骨組みだけ)", () => {
  const html = renderRow(makeItem({ title: "" }));
  expect(html).not.toContain("data-note-title");
});

// 1 ノートに複数の画像があれば、出現順に最大 5 枚を帯に並べる。
// 2 枚目以降は行の幅 (li の @container) で出し入れし、動くのは 1 枚目だけ
const PHOTOS = Array.from(
  { length: 7 },
  (_, i) => `00000000-0000-4000-8000-00000000000${i}.jpg`,
);

test.each(["compact", "medium", "card"] as const)(
  "%s 表示では複数の画像を 5 枚までビューアの釦にして並べる",
  (view) => {
    const memo = PHOTOS.map((name) => `![](/api/images/${name})`).join("\n");
    const html = renderInViewer(makeItem({ memo: `写真\n${memo}` }), undefined, view);
    for (const name of PHOTOS.slice(0, 5)) {
      expect(html).toContain(`data-viewer-image="${name}"`);
    }
    expect(html).not.toContain(PHOTOS[5]);
    expect(html.match(/data-row-thumb=/g)).toHaveLength(1);
    // 2 枚目以降は幅で出し入れする (1 枚目は常に出す)
    expect(html).toContain("hidden @lg:flex");
  },
);

test("行の li は幅でサムネの枚数を決める container になる", () => {
  const html = renderRow(makeItem({ memo: `![](/api/images/${PHOTOS[0]})` }));
  expect(html).toMatch(/<li class="@container/);
});

// 行に出す項目 (docs/135)。旧い 3 段に無かった組み合わせ

const NO_FIELDS = { img: false, date: false, tags: false, body: false };

const renderWith = (
  item: Item,
  view: Parameters<typeof ItemRow>[0]["view"],
) =>
  renderToStaticMarkup(
    <ul>
      <ItemRow item={item} href={`/item/${item.itemId}`} view={view} />
    </ul>,
  );

const DATED = makeItem({
  memo: `# 抵抗のメモ\n本文の 1 行目\n![](/api/images/${IMAGE})`,
  tags: ["抵抗"],
  createdAt: new Date("2025-03-04T16:00:00Z"),
  updatedAt: new Date("2026-12-07T15:30:00Z"),
});

test("日付は並び順に合わせた列を JST の年月日で出す", () => {
  const updated = renderWith(DATED, {
    layout: "list",
    fields: { ...NO_FIELDS, date: true },
    dateKey: "updatedAt",
  });
  const created = renderWith(DATED, {
    layout: "list",
    fields: { ...NO_FIELDS, date: true },
    dateKey: "createdAt",
  });

  // 15:30Z は JST で翌日の 00:30
  expect(updated).toContain(">2026-12-08</time>");
  expect(updated).toContain('title="更新日"');
  expect(created).toContain(">2025-03-05</time>");
  expect(created).toContain('title="作成日"');
});

test("日付を切れば出さない", () => {
  const html = renderWith(DATED, ROW_VIEW.compact);
  expect(html).not.toContain("<time");
});

test("リストでも本文を出せる (2 行で切る)", () => {
  const html = renderWith(DATED, {
    layout: "list",
    fields: { ...NO_FIELDS, body: true },
    dateKey: "updatedAt",
  });
  expect(html).toContain("本文の 1 行目");
  expect(html).toContain("line-clamp-2");
});

test("グリッドで本文を切れば本文を出さない", () => {
  const html = renderWith(DATED, {
    layout: "grid",
    fields: { ...NO_FIELDS, img: true, tags: true },
    dateKey: "updatedAt",
  });
  expect(html).not.toContain("本文の 1 行目");
  expect(html).toContain("#抵抗");
});

test("画像を切ればサムネを出さない", () => {
  const html = renderWith(DATED, {
    layout: "list",
    fields: { ...NO_FIELDS, tags: true },
    dateKey: "updatedAt",
  });
  expect(html).not.toContain(IMAGE);
  expect(html).not.toContain("data-row-thumb");
});

test("タグを切ったグリッドはタグの行 (高さ揃えの箱) ごと出さない", () => {
  const html = renderWith(makeItem({ memo: "# 題" }), {
    layout: "grid",
    fields: { ...NO_FIELDS, img: true },
    dateKey: "updatedAt",
  });
  expect(html).not.toContain("min-h-4");
});

test("タグを入れたグリッドはタグの無いノートでも行の高さを取る", () => {
  const html = renderWith(makeItem({ memo: "# 題" }), ROW_VIEW.card);
  expect(html).toContain("min-h-4");
});

test("リストでタグか本文を出す行は 2 行ぶんのサムネ、題だけなら 1 行ぶん", () => {
  const withBody = renderWith(DATED, {
    layout: "list",
    fields: { ...NO_FIELDS, img: true, body: true },
    dateKey: "updatedAt",
  });
  const titleOnly = renderWith(DATED, {
    layout: "list",
    fields: { ...NO_FIELDS, img: true, date: true },
    dateKey: "updatedAt",
  });
  expect(withBody).toContain("size-10");
  expect(titleOnly).toContain("size-6");
});
