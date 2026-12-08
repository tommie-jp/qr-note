import { undo, history } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState, type Extension } from "@codemirror/state";
import { describe, expect, test } from "vitest";
import { formatSpec } from "./markdownFormat";
import { canWrapPasteAt, pasteMediaSpecs } from "./embedUrlFormat";

// 外部 URL の表示の記法 (docs/133-外部メディア表示計画.md §4)。
// 本文と選択の書き方は textColorFormat.test.ts と同じ: `|` がカーソル、`«...»` が選択

const SEL_START = "«";
const SEL_END = "»";

// コードブロックの行かどうかは構文木に聞くので、本番と同じ言語を載せる
const LANGUAGE: Extension[] = [markdown({ base: markdownLanguage })];

function parse(marked: string, extensions = LANGUAGE): EditorState {
  const start = marked.indexOf(SEL_START);
  if (start >= 0) {
    const end = marked.indexOf(SEL_END) - 1;
    return EditorState.create({
      doc: marked.replace(SEL_START, "").replace(SEL_END, ""),
      selection: { anchor: start, head: end },
      extensions,
    });
  }
  const cursor = marked.indexOf("|");
  return EditorState.create({
    doc: marked.replace("|", ""),
    selection: { anchor: cursor },
    extensions,
  });
}

function show(state: EditorState): string {
  const { from } = state.selection.main;
  const doc = state.doc.toString();
  return `${doc.slice(0, from)}|${doc.slice(from)}`;
}

function embed(marked: string): string {
  const state = parse(marked);
  return show(state.update(formatSpec(state, "embed")).state);
}

describe("書式メニュー「URL を表示」", () => {
  test("素の URL を ![](url) に包む", () => {
    expect(embed("写真 https://example.com/a.png| です")).toBe(
      "写真 ![](https://example.com/a.png)| です",
    );
  });

  test("URL の途中にカーソルがあっても包む・末尾の句読点は含めない", () => {
    expect(embed("見て https://exa|mple.com/a.png。")).toBe(
      "見て ![](https://example.com/a.png)|。",
    );
  });

  test("拡張子の無い URL も包む (メニューは明示の操作なので)", () => {
    expect(embed("|https://cdn.example.com/photo?w=800")).toBe(
      "![](https://cdn.example.com/photo?w=800)|",
    );
  });

  test("包んだものは外す。ラベルがあればリンクに戻す", () => {
    expect(embed("![](https://example.com/a.png)|")).toBe("https://example.com/a.png|");
    // (カーソルの印に | を使うので、幅記法 `![写真|200]` はここでは書けない)
    expect(embed("![写真](https://exa|mple.com/a.png)")).toBe(
      "[写真](https://example.com/a.png)|",
    );
  });

  test("リンク [ラベル](url) は先頭に ! を足して表示にする", () => {
    expect(embed("[動画](https://example.com/v.mp4|)")).toBe(
      "![動画](https://example.com/v.mp4)|",
    );
  });

  test("自前の添付は外さない (URL が無いので骨組みも入れない位置では何もしない)", () => {
    const state = parse("«![](/api/images/x.png)»");
    expect(formatSpec(state, "embed")).toEqual({});
  });

  test("何も無い所では ![]() を入れて括弧の中にカーソルを置く", () => {
    expect(embed("前 | 後")).toBe("前 ![](|) 後");
  });

  test("コードブロックとインラインコードの中は触らない", () => {
    const fenced = parse("```\nhttps://example.com/a.png|\n```");
    expect(formatSpec(fenced, "embed")).toEqual({});
    const inline = parse("`https://example.com/a.png|`");
    expect(formatSpec(inline, "embed")).toEqual({});
  });

  test("引用符・<> の中の URL、http の URL には何もしない (骨組みも入れない)", () => {
    for (const marked of [
      '"https://example.com/a.png|"',
      "<https://example.com/a.png|>",
      "http://example.com/a.png|",
    ]) {
      const state = parse(marked);
      expect(formatSpec(state, "embed")).toEqual({});
    }
  });

  test("自前の添付の記法の中にカーソルがあっても壊さない", () => {
    const state = parse("![](/api/im|ages/a.webp)");
    expect(formatSpec(state, "embed")).toEqual({});
  });

  test("対になった丸括弧は URL に含めて包む (Wikipedia の画像)", () => {
    expect(embed("https://upload.example.org/x/Foo_(bar).png|")).toBe(
      "![](https://upload.example.org/x/Foo_%28bar%29.png)|",
    );
    // 対の無い閉じ括弧は文の括弧として外に残す
    expect(embed("(写真 https://example.com/a.png|)")).toBe(
      "(写真 ![](https://example.com/a.png)|)",
    );
  });
});

describe("貼り付けで包む", () => {
  test("包んでよい位置の判定", () => {
    const at = (marked: string) => {
      const state = parse(marked);
      return canWrapPasteAt(state, state.selection.main.from);
    };
    expect(at("写真: |")).toBe(true);
    expect(at("![](|)")).toBe(false);
    expect(at("<|>")).toBe(false);
    expect(at("`a|b`")).toBe(false);
    expect(at("```\n|\n```")).toBe(false);
  });

  test("2 手で包み、undo 1 回で素の URL、もう 1 回で貼る前に戻る", () => {
    let state = parse("写真: |", [...LANGUAGE, history()]);
    const url = "https://example.com/a_(1).png";
    for (const spec of pasteMediaSpecs(state, url, url)) {
      state = state.update(spec).state;
    }
    expect(show(state)).toBe("写真: ![](https://example.com/a_%281%29.png)|");

    const undoOnce = (s: EditorState): EditorState => {
      let next = s;
      undo({ state: s, dispatch: (tr) => (next = tr.state) });
      return next;
    };
    state = undoOnce(state);
    expect(state.doc.toString()).toBe("写真: https://example.com/a_(1).png");
    state = undoOnce(state);
    expect(state.doc.toString()).toBe("写真: ");
  });

  test("選択していた文字は URL で置き換える", () => {
    let state = parse("«古い»");
    const url = "https://example.com/v.mp4";
    for (const spec of pasteMediaSpecs(state, url, url)) {
      state = state.update(spec).state;
    }
    expect(show(state)).toBe("![](https://example.com/v.mp4)|");
  });

  test("貼った文字の前後の空白 (行ごとコピーした改行) は記法の外に残す", () => {
    let state = parse("|続き");
    const url = "https://example.com/a.png";
    for (const spec of pasteMediaSpecs(state, ` ${url}\n`, url)) {
      state = state.update(spec).state;
    }
    expect(show(state)).toBe(" ![](https://example.com/a.png)\n|続き");
  });
});
