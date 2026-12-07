import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { MarkdownView } from "./MarkdownView";

// 文字の色・蛍光ペン (docs/132-文字色計画.md)。remarkTextColor が刻んだ class が
// サニタイズを通って span に残るところまでを、閲覧の描画で見る

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
}));

const render = (markdown: string) =>
  renderToStaticMarkup(<MarkdownView markdown={markdown} />);

describe("文字の色", () => {
  test("{red:文字} は色の class を持つ span になる", () => {
    const html = render("これは {red:重要} です");
    expect(html).toContain('<span class="note-color-red">重要</span>');
    expect(html).not.toContain("{red:");
    expect(html).toContain("これは ");
    expect(html).toContain(" です");
  });

  test("日本語の名前でも同じ class になる", () => {
    expect(render("{赤:重要}")).toContain('<span class="note-color-red">重要</span>');
  });

  test("蛍光ペン", () => {
    expect(render("{bg-yellow:ここ}")).toContain(
      '<span class="note-marker-yellow">ここ</span>',
    );
    expect(render("{蛍光黄:ここ}")).toContain(
      '<span class="note-marker-yellow">ここ</span>',
    );
  });

  test("1 行に 2 つ書ける", () => {
    const html = render("{red:赤} と {blue:青}");
    expect(html).toContain('<span class="note-color-red">赤</span>');
    expect(html).toContain('<span class="note-color-blue">青</span>');
  });

  test("中に太字を書ける (赤い太字)", () => {
    expect(render("{red:**太字**と文字}")).toContain(
      '<span class="note-color-red"><strong>太字</strong>と文字</span>',
    );
  });

  test("太字の中にも書ける", () => {
    expect(render("**{red:太字}**")).toContain(
      '<strong><span class="note-color-red">太字</span></strong>',
    );
  });

  test("中のコードと数式の波括弧は閉じと数えない", () => {
    const code = render("{red:`{a}` です}");
    expect(code).toContain('<span class="note-color-red"><code>{a}</code> です</span>');
    const math = render("{red:$\\frac{a}{b}$ です}");
    expect(math).toContain('<span class="note-color-red">');
    expect(math).toContain("katex");
    expect(math).not.toContain("{red:");
  });

  test("中のタグはリンクになる", () => {
    const html = render("{red:#抵抗 を見る}");
    expect(html).toContain('<span class="note-color-red"><a');
  });

  test("表のセルの中でも色になる", () => {
    const html = render("| a | b |\n| --- | --- |\n| {red:x} | y |");
    expect(html).toContain('<td><span class="note-color-red">x</span></td>');
  });
});

describe("記法にならないもの", () => {
  test("表に無い名前は文字のまま", () => {
    expect(render("{foo:bar} {a: 1}")).toContain("{foo:bar} {a: 1}");
  });

  test("空・閉じ忘れは文字のまま", () => {
    expect(render("{red:}")).toContain("{red:}");
    expect(render("{red:閉じない")).toContain("{red:閉じない");
  });

  test("行をまたがない", () => {
    const html = render("{red:1 行目\n2 行目}");
    expect(html).not.toContain("note-color-red");
    expect(html).toContain("{red:1 行目");
  });

  test("中に { があれば外側は文字のまま (入れ子は作らない)", () => {
    const html = render("{red:a {blue:b} c}");
    expect(html).not.toContain("note-color-red");
    expect(html).toContain('<span class="note-color-blue">b</span>');
  });

  test("太字の中の波括弧でも閉じを諦める (編集画面と同じ見方)", () => {
    expect(render("{red:**{x**}")).not.toContain("note-color-red");
  });

  test("コードの中は記法にしない", () => {
    expect(render("`{red:x}`")).toContain("<code>{red:x}</code>");
    expect(render("```\n{red:x}\n```")).not.toContain("note-color-red");
  });
});

describe("サニタイズ", () => {
  // 生 HTML は無効。本文から色の class を直に書く道は無い
  test("本文に書いた span は通らない", () => {
    const html = render('<span class="note-color-red">x</span>');
    expect(html).not.toContain("note-color-red");
  });
});

// 答え隠しは text ノード 1 つの中だけを見る。色が先に text を割ると
// 答え隠しが掛からず、答えが見えてしまう
// 閉じた答え隠しは「答えを表示」の釦になる (中身は押すまで HTML に出ない)
const SPOILER_BUTTON = 'aria-label="答えを表示"';

describe("答え隠しとの重なり", () => {
  test("答え隠しの中の色は触らない (答えは隠れたまま)", () => {
    const html = render("word ||{red:答え}||");
    expect(html).toContain(SPOILER_BUTTON);
    expect(html).not.toContain("答え}");
    expect(html).not.toContain("||");
    expect(html).not.toContain("note-color-red");
  });

  test("色の閉じだけが答え隠しの中にあっても、答え隠しを壊さない", () => {
    const html = render("{red:a ||b} c||");
    expect(html).toContain(SPOILER_BUTTON);
    expect(html).not.toContain("b}");
    expect(html).not.toContain("||");
  });

  test("色の中に答え隠しを書ける", () => {
    const html = render("{red:word ||答え||}");
    expect(html).toContain('<span class="note-color-red">word ');
    expect(html).toContain(SPOILER_BUTTON);
    expect(html).not.toContain("||");
  });
});

describe("裸の URL", () => {
  // GFM の自動リンクは閉じの } まで URL と読む。色が閉じず、リンク先も壊れていた
  test("URL をそのまま色で囲める (リンク先に } が付かない)", () => {
    const html = render("{red:https://example.com/x}");
    expect(html).toContain('<span class="note-color-red"><a');
    expect(html).toContain('href="https://example.com/x"');
    expect(html).not.toContain("%7D");
    expect(html).not.toContain("{red:");
  });

  test("色と関係ない URL は今までどおり", () => {
    expect(render("https://example.com/x} です")).toContain(
      'href="https://example.com/x%7D"',
    );
  });
});
