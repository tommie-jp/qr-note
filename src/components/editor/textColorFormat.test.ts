import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, test } from "vitest";
import { formatSpec, textStyleAction, type FormatAction } from "./markdownFormat";

// 書式メニューの「文字の色」「蛍光ペン」(docs/132-文字色計画.md §5)。
// 本文と選択の書き方は markdownFormat.test.ts と同じ: `|` がカーソル、`«...»` が選択

const SEL_START = "«";
const SEL_END = "»";

// コードブロックの行かどうかは構文木に聞くので、本番と同じ言語を載せる
const LANGUAGE = [markdown({ base: markdownLanguage })];

function parse(marked: string): EditorState {
  const start = marked.indexOf(SEL_START);
  if (start >= 0) {
    const end = marked.indexOf(SEL_END) - 1;
    return EditorState.create({
      doc: marked.replace(SEL_START, "").replace(SEL_END, ""),
      selection: { anchor: start, head: end },
      extensions: LANGUAGE,
    });
  }
  const cursor = marked.indexOf("|");
  return EditorState.create({
    doc: marked.replace("|", ""),
    selection: { anchor: cursor },
    extensions: LANGUAGE,
  });
}

function apply(marked: string, action: FormatAction): string {
  const state = parse(marked);
  const next = state.update(formatSpec(state, action)).state;
  const { from, to } = next.selection.main;
  const doc = next.doc.toString();
  return from === to
    ? `${doc.slice(0, from)}|${doc.slice(from)}`
    : `${doc.slice(0, from)}${SEL_START}${doc.slice(from, to)}${SEL_END}${doc.slice(to)}`;
}

const RED = textStyleAction("red");
const BLUE = textStyleAction("blue");
const MARKER = textStyleAction("bg-yellow");
const NONE = textStyleAction(null);

describe("選択に色を付ける", () => {
  test("選択を包む (選択は中身のまま残る)", () => {
    expect(apply("これは«大事»です", RED)).toBe("これは{red:«大事»}です");
  });

  test("蛍光ペンも同じ形", () => {
    expect(apply("これは«大事»です", MARKER)).toBe("これは{bg-yellow:«大事»}です");
  });

  test("中身を選んで同じ色を押すと外れる", () => {
    expect(apply("これは{red:«大事»}です", RED)).toBe("これは«大事»です");
  });

  test("記法ごと選んで同じ色を押しても外れる", () => {
    expect(apply("これは«{red:大事}»です", RED)).toBe("これは«大事»です");
  });

  test("別の色を押すと色名だけ差し替える (入れ子にしない)", () => {
    expect(apply("これは{red:«大事»}です", BLUE)).toBe("これは{blue:«大事»}です");
  });

  test("文字の色を蛍光ペンに替えられる", () => {
    expect(apply("{red:«大事»}", MARKER)).toBe("{bg-yellow:«大事»}");
  });

  test("日本語で書いた色も同じ色と見て外す・差し替える", () => {
    expect(apply("{赤:«大事»}", RED)).toBe("«大事»");
    expect(apply("{赤:«大事»}", BLUE)).toBe("{blue:«大事»}");
  });

  test("色の一部だけを選んでも、その色を丸ごと替える", () => {
    expect(apply("{red:と«て»も}", BLUE)).toBe("{blue:と«て»も}");
  });

  test("色を丸ごと含む選択は、中の色を外してから包む", () => {
    expect(apply("«これは{red:大事}です»", BLUE)).toBe("{blue:«これは大事です»}");
  });

  test("色の境目を半端にまたぐ選択は何もしない (入れ子を作らない)", () => {
    expect(apply("これ«は{red:大»事}です", BLUE)).toBe("これ«は{red:大»事}です");
  });
});

describe("選択なし", () => {
  test("色の外では記法だけ置いて、間にカーソルを入れる", () => {
    expect(apply("これは|です", RED)).toBe("これは{red:|}です");
  });

  test("色の中にカーソルがあれば、その色を替える", () => {
    expect(apply("これは{red:大|事}です", BLUE)).toBe("これは{blue:大|事}です");
  });

  test("色の中で同じ色を押すと外れる", () => {
    expect(apply("これは{red:大|事}です", RED)).toBe("これは大|事です");
  });

  test("数式の波括弧を中に持つ色でも、その色と判る", () => {
    expect(apply("{red:$\\frac{a}{b}$ で|す}", RED)).toBe("$\\frac{a}{b}$ で|す");
  });
});

describe("なし (外す)", () => {
  test("カーソルのある色を外す", () => {
    expect(apply("これは{red:大|事}です", NONE)).toBe("これは大|事です");
  });

  test("蛍光ペンも外す", () => {
    expect(apply("{bg-yellow:大|事}", NONE)).toBe("大|事");
  });

  test("選択の中の色を全部外す", () => {
    expect(apply("«{red:赤} と {blue:青}»", NONE)).toBe("«赤 と 青»");
  });

  test("色の無いところでは何もしない", () => {
    expect(apply("これは|です", NONE)).toBe("これは|です");
    expect(apply("これは«大事»です", NONE)).toBe("これは«大事»です");
  });
});

describe("複数行と行頭の記法", () => {
  test("行ごとに包む", () => {
    expect(apply("«一行目\n二行目»", RED)).toBe("{red:«一行目}\n{red:二行目»}");
  });

  test("行頭の記法 (見出し・箇条書き・チェックボックス・引用) の後ろから包む", () => {
    expect(apply("«# 見出し\n- 項目\n- [ ] やること\n> 引用»", RED)).toBe(
      "«# {red:見出し}\n- {red:項目}\n- [ ] {red:やること}\n> {red:引用»}",
    );
  });

  test("空行は飛ばす", () => {
    expect(apply("«一\n\n二»", RED)).toBe("{red:«一}\n\n{red:二»}");
  });

  test("全部の行が既にその色なら外す", () => {
    expect(apply("«{red:一}\n{red:二}»", RED)).toBe("«一\n二»");
  });

  test("一部の行だけその色なら、外さずに揃える", () => {
    expect(apply("«{red:一}\n二»", RED)).toBe("«{red:一}\n{red:二»}");
  });

  test("1 行でも行頭の記法は外に残す", () => {
    expect(apply("«- 項目»", RED)).toBe("«- {red:項目»}");
  });
});

describe("知らない名前", () => {
  test("表に無い色は何もしない (「なし」と取り違えて外さない)", () => {
    expect(apply("{red:大|事}", "style:nosuch")).toBe("{red:大|事}");
  });
});

describe("波括弧を含む選択", () => {
  // 記法の規則で、中に { } があると色にならない。包むと記法だけが積み重なる
  test("波括弧を含む文字は包まない", () => {
    expect(apply("«f(x) = {1, 2}»", RED)).toBe("«f(x) = {1, 2}»");
    expect(apply("«a}b»", RED)).toBe("«a}b»");
  });

  test("数式・コードの中の波括弧は数えない", () => {
    expect(apply("«$\\frac{a}{b}$ です»", RED)).toBe("{red:«$\\frac{a}{b}$ です»}");
    expect(apply("«`{a}` です»", RED)).toBe("{red:«`{a}` です»}");
  });
});

describe("コードの中", () => {
  test("インラインコードに書いた記法は色と見ない (外す・替えるの対象にしない)", () => {
    expect(apply("`{red:大|事}`", NONE)).toBe("`{red:大|事}`");
  });

  test("コードフェンスの行は包まない", () => {
    expect(apply("```\n«code»\n```", RED)).toBe("```\n«code»\n```");
  });

  test("コードフェンスの中の記法は色と見ない", () => {
    expect(apply("```\n{red:大|事}\n```", NONE)).toBe("```\n{red:大|事}\n```");
  });
});
