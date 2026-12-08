import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { Item } from "@/generated/prisma/client";
import { legacyListProps, type LegacyRowName } from "@/test/rowViews";

type ViewMode = LegacyRowName | "image";
import { ItemList } from "./ItemList";
import { SelectModeProvider } from "../search/SelectModeProvider";

// ItemList がプレビュー中のノート (docs/86 §4) を usePathname から導くため、
// router の外でも描けるようにモックする。unstable_rethrow は
// SwipeToTrashRow が import しているので居るだけでよい
const nav = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  unstable_rethrow: () => {},
}));

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    itemId: "1",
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

const noop = () => {};

const render = (
  items: Item[],
  query = "",
  registerHref: string | null = null,
  trashedMatches = 0,
  view: ViewMode = "compact",
  circuitThumbs?: Record<string, string[]>,
  mathTexts?: Record<string, { title?: string; preview?: string }>,
) =>
  // 選択モードは下部バーと共有する context なので、単体でも provider が要る
  // (docs/31-下部操作バー計画.md §5-2)
  renderToStaticMarkup(
    <SelectModeProvider>
      <ItemList
        items={items}
        query={query}
        page={1}
        sort="updated"
        action={async () => ({ mode: "add", changes: [] })}
        undoTagAction={async () => {}}
        {...legacyListProps(view)}
        trashAction={noop}
        pinAction={noop}
        registerHref={registerHref}
        trashedMatches={trashedMatches}
        circuitThumbs={circuitThumbs}
        mathTexts={mathTexts}
      />
    </SelectModeProvider>,
  );

test("各アイテムを行として描画する", () => {
  const html = render([
    makeItem({ itemId: "4951", memo: "BJT NPN" }),
    makeItem({ itemId: "4502", memo: "BFP420" }),
  ]);
  expect(html).toContain('href="/item/4951"');
  expect(html).toContain('href="/item/4502"');
});

test("選択モードに入るまではツールバーもチェックボックスも出さない", () => {
  // 選択モードの入り口 (「選択」ボタン) は下部バーが持つので、ここには無い
  const html = render([makeItem({ itemId: "4951" })]);
  expect(html).not.toContain("件を選択中");
  expect(html).not.toContain('type="checkbox"');
});

test("0 件のときは該当なしメッセージを出す", () => {
  const html = render([]);
  expect(html).toContain("該当する部品がありません");
});

test("0 件 + 登録リンクありなら「新規登録」を出す", () => {
  // スキャンした未登録コードから新規ノートを作る導線
  // (docs/10-スキャン新規登録計画.md)
  const html = render([], "9784873115658", "/edit/4952?code=9784873115658");
  expect(html).toContain("該当する部品がありません");
  expect(html).toContain('href="/edit/4952?code=9784873115658"');
  // 何が作られるか見せる (押し間違えても更新するまで作成されない)
  expect(html).toContain("#9784873115658");
  expect(html).toContain("新規登録");
});

test("検索語が #付きでも、作られるタグを # 1 つで見せる (docs/111 §7)", () => {
  const html = render([], "#1250", "/edit/4952?code=1250");
  expect(html).toContain("#1250");
  expect(html).not.toContain("##1250");
});

test("0 件でも登録リンクが無ければ「新規登録」を出さない", () => {
  // タグにできないコード (URL・複数語) はサーバ側で null になる
  const html = render([], "https://example.com/evil", null);
  expect(html).toContain("該当する部品がありません");
  expect(html).not.toContain("新規登録");
});

test("1 件以上あれば「新規登録」を出さない", () => {
  const html = render(
    [makeItem({ itemId: "4951" })],
    "9784873115658",
    "/edit/4952?code=9784873115658",
  );
  expect(html).not.toContain("新規登録");
});

// 0 件でもゴミ箱に同じ条件の一致があれば知らせる (docs/12-ゴミ箱計画.md §5)。
// 消したノートを探して 0 件のときや、ゴミ箱のノートと同じコードを
// 再スキャンして二重登録しかけたときの受け皿
test("0 件 + ゴミ箱に一致があれば案内リンクを出す", () => {
  const html = render([], "9784873115658", null, 2);
  expect(html).toContain("ゴミ箱に 2 件");
  expect(html).toContain('href="/trash"');
});

test("ゴミ箱に一致が無ければ案内を出さない", () => {
  const html = render([], "9784873115658", null, 0);
  expect(html).not.toContain("ゴミ箱");
});

test("ゴミ箱の案内と「新規登録」は共存する (復元か新規かはユーザが選ぶ)", () => {
  // 同じ本の 2 冊目など、新規が正しい場合もあるのでボタンは残す
  const html = render([], "9784873115658", "/edit/4952?code=9784873115658", 1);
  expect(html).toContain("ゴミ箱に 1 件");
  expect(html).toContain("新規登録");
});

// 表示モード (docs/23-検索結果表示モード計画.md)。
// 切替そのものは下部バーへ移したので (BottomActionBar.test.tsx)、
// ここでは受け取ったモードで描き分けられることだけを見る

test("グリッド表示はカラム数を指定せず画面幅に任せる", () => {
  // スマホ 1 列 / PC 2 列以上は auto-fill が決める。モードでカラム数を
  // 固定すると、狭い画面で 2 列になり何も読めなくなる
  const html = render([makeItem()], "", null, 0, "card");
  expect(html).toContain("auto-fill");
});

test("カードの下限幅は器の幅で頭打ちにする (狭い画面で横スクロールを出さない)", () => {
  // 素の minmax(20rem,1fr) だと、器が 20rem より狭い画面 (実測: 320px 端末で
  // 器は 273px) でも列が 20rem に広がり横スクロールが出た
  const html = render([makeItem()], "", null, 0, "card");
  expect(html).toContain("minmax(min(20rem,100%),1fr)");
});

test("リスト表示は 1 カラムの一覧 (グリッドにしない)", () => {
  const html = render([makeItem()], "", null, 0, "compact");
  expect(html).toContain("divide-y");
  expect(html).not.toContain("auto-fill");
});

test("0 件の案内はグリッド表示でも全カラムに渡す", () => {
  const html = render([], "", null, 0, "card");
  expect(html).toContain("該当する部品がありません");
  expect(html).toContain("col-span-full");
});

// 画像表示 (docs/32-画像表示モード計画.md)。描画は ImageMasonry に丸ごと
// 委譲する (タイルの中身は components/item/ImageMasonry.test.tsx が見る)。
//
// 選択モード中は compact の一覧へ畳む (タイルは画像単位でノート単位ではなく、
// 画像なしノートが選択対象から漏れるため) が、選択モードの描画は静的には
// 作れない (SelectModeProvider の state を外から入れられない —
// BottomActionBar.test.tsx の色反転と同じ制約) ので、そこはブラウザで確認する

const IMAGE = "0421547b-ee29-4613-a6d4-da0f41f94054.jpg";

test("画像表示は画像だけを Grid で敷き詰め、画像なしノートを出さない", () => {
  const html = render(
    [
      makeItem({ itemId: "10", memo: `![](/api/images/${IMAGE})` }),
      makeItem({ itemId: "20", memo: "画像なしのノート" }),
    ],
    "",
    null,
    0,
    "image",
  );
  // 行優先の Grid で敷き詰める (縦詰めの multi-column ではない・docs/32 §1)
  expect(html).toContain("grid");
  expect(html).not.toContain("columns-");
  expect(html).toContain(`/api/images/${IMAGE}?thumb=1`);
  expect(html).toContain('href="/item/10"');
  // 一覧の行 (divide-y) ではなく、画像なしノートはどこにも出ない
  expect(html).not.toContain("divide-y");
  expect(html).not.toContain('href="/item/20"');
});

// 回路図サムネの中継 (docs/68-一覧回路図サムネ計画.md §5)。
// 表示の中身は components/item/ItemRow.test.tsx / components/item/ImageMasonry.test.tsx が見る。ここは
// prop が正しい部品まで届くことだけを確かめる

// 回路図の SVG の hash (docs/124 §1)
const CIRCUIT_SVG = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

test("小/大表示は回路図サムネの先頭 1 枚を行へ降ろす", () => {
  const html = render(
    [makeItem({ itemId: "10", memo: "RC 回路" })],
    "",
    null,
    0,
    "compact",
    { "10": [CIRCUIT_SVG] },
  );
  expect(html).toContain("circuit-thumb");
  expect(html).toContain('src="/api/circuits/svg/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"');
});

test("画像表示は回路図サムネを masonry へ丸ごと降ろす", () => {
  const html = render(
    [makeItem({ itemId: "10", memo: "RC 回路" })],
    "",
    null,
    0,
    "image",
    { "10": [CIRCUIT_SVG] },
  );
  expect(html).toContain("circuit-thumb");
  expect(html).toContain('href="/item/10"');
});

test("画像表示でも 0 件時は該当なしの案内と新規登録の導線を失わない", () => {
  const html = render(
    [],
    "9784873115658",
    "/edit/4952?code=9784873115658",
    0,
    "image",
  );
  expect(html).toContain("該当する部品がありません");
  expect(html).toContain("新規登録");
});

// 数式入りタイトル/プレビューの中継 (docs/69-一覧数式計画.md)

const MATH_HTML = '<span class="katex">E=100</span>';

test("小/大表示は数式 HTML を行へ降ろす", () => {
  const html = render(
    [makeItem({ itemId: "10", memo: "$E=100$ の回路" })],
    "",
    null,
    0,
    "compact",
    undefined,
    { "10": { title: MATH_HTML } },
  );
  expect(html).toContain('class="katex"');
  expect(html).not.toContain("$E=100$");
});

test("画像表示は数式 HTML を masonry へ降ろす", () => {
  const html = render(
    [makeItem({ itemId: "10", memo: `$E=100$\n![](/api/images/${IMAGE})` })],
    "",
    null,
    0,
    "image",
    undefined,
    { "10": { title: MATH_HTML } },
  );
  expect(html).toContain('class="katex"');
});

// プレビューペインで開いているノートの行の印 (docs/86 §4)

test("プレビュー中のノートの行にだけ選択の印を付ける", () => {
  nav.pathname = "/item/4951";
  try {
    const html = render([
      makeItem({ itemId: "4951", memo: "BJT NPN" }),
      makeItem({ itemId: "4502", memo: "BFP420" }),
    ]);
    // aria-current は選択行のタイトルリンク 1 か所だけ
    expect(html.split('aria-current="page"').length - 1).toBe(1);
    // 地色は CSS 変数で受ける (docs/88-選択行の色計画.md)。色そのものは
    // layout が html に立てるので、ここで確かめられるのは「印が付くか」だけ
    expect(html).toContain("bg-[var(--row-tint-bg)]");
  } finally {
    nav.pathname = "/";
  }
});

test("プレビューを開いていなければ選択の印は無い", () => {
  const html = render([makeItem({ itemId: "4951" })]);
  expect(html).not.toContain('aria-current="page"');
  expect(html).not.toContain("bg-[var(--row-tint-bg)]");
});

// シークレット内検索の一致を行として出す (docs/131)
function renderWithSecretLabels(view: ViewMode = "compact") {
  return renderToStaticMarkup(
    <SelectModeProvider>
      <ItemList
        items={[
          makeItem({ itemId: "s1", memo: "# 銀行まとめ" }),
          makeItem({ itemId: "n1", memo: "# ふつうのノート" }),
        ]}
        query="口座"
        page={1}
        sort="updated"
        action={async () => ({ mode: "add", changes: [] })}
        undoTagAction={async () => {}}
        {...legacyListProps(view)}
        trashAction={noop}
        pinAction={noop}
        registerHref={null}
        trashedMatches={0}
        secretLabels={{ s1: ["口座", "暗証"] }}
      />
    </SelectModeProvider>,
  );
}

test.each(["compact", "medium", "card"] as const)(
  "シークレット内の一致の行に 🔒 ラベルの印を付ける (%s)",
  (view) => {
    const html = renderWithSecretLabels(view);

    expect(html).toContain("シークレット内の一致:");
    expect(html).toContain("口座・暗証");
    // 印は当たった行にだけ
    expect(html.match(/シークレット内の一致:/g)).toHaveLength(1);
  },
);

test("シークレット内の一致の行も、通常の行と同じく検索語を載せた URL で開く (押しても検索語が消えない)", () => {
  const html = renderWithSecretLabels();

  expect(html).toContain(`href="/item/s1?q=${encodeURIComponent("口座")}"`);
  expect(html).toContain(`href="/item/n1?q=${encodeURIComponent("口座")}"`);
});

test("印を渡さなければ、今までと同じ行 (印なし)", () => {
  const html = render([makeItem({ itemId: "4951", memo: "BJT NPN" })], "bjt");

  expect(html).not.toContain("シークレット内の一致:");
});

test("シークレット内の一致の行は顔 (サムネ) を出さない — 行が出ても画像を取りに行かない", () => {
  const image = "0421547b-ee29-4613-a6d4-da0f41f94054.webp";
  const html = renderToStaticMarkup(
    <SelectModeProvider>
      <ItemList
        items={[
          makeItem({ itemId: "s1", memo: `# 秘密のノート\n![写真](/api/images/${image})` }),
          makeItem({ itemId: "s2", memo: "# 回路のノート" }),
        ]}
        query="口座"
        page={1}
        sort="updated"
        action={async () => ({ mode: "add", changes: [] })}
        undoTagAction={async () => {}}
        {...legacyListProps("card")}
        trashAction={noop}
        pinAction={noop}
        registerHref={null}
        trashedMatches={0}
        circuitThumbs={{ s2: ["hash2"] }}
        secretLabels={{ s1: ["口座"], s2: ["暗証"] }}
      />
    </SelectModeProvider>,
  );

  expect(html).not.toContain("/api/images/");
  expect(html).not.toContain("/api/circuits/");
  expect(html).not.toContain("<img");
});
