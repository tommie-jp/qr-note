import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, test } from "vitest";
import { buildTextColorMarks } from "./textColorMarks";

// ライブプレビューの文字の色 (docs/132-文字色計画.md §6)。
// 見るのは「どこに色を掛け、いつ記法を隠すか」

interface Found {
  from: number;
  to: number;
  // 色の class。記法を隠す装飾は null
  className: string | null;
}

function marks(doc: string, anchor: number, head = anchor): Found[] {
  const state = EditorState.create({
    doc,
    selection: { anchor, head },
    extensions: [markdown({ base: markdownLanguage })],
  });
  const found: Found[] = [];
  const iter = buildTextColorMarks(state).iter();
  while (iter.value !== null) {
    const className = (iter.value.spec as { class?: string }).class ?? null;
    found.push({ from: iter.from, to: iter.to, className });
    iter.next();
  }
  return found;
}

const DOC = "これは {red:重要} です";
const OPEN = DOC.indexOf("{");
const BODY = DOC.indexOf("重");
const CLOSE = DOC.indexOf("}");

describe("buildTextColorMarks", () => {
  test("カーソルが外なら、中身に色を掛けて記法を隠す", () => {
    expect(marks(DOC, 0)).toEqual([
      { from: OPEN, to: BODY, className: null },
      { from: BODY, to: CLOSE, className: "note-color-red" },
      { from: CLOSE, to: CLOSE + 1, className: null },
    ]);
  });

  test("カーソルが触れていれば記法を出す (色は付けたまま)", () => {
    expect(marks(DOC, BODY + 1)).toEqual([
      { from: BODY, to: CLOSE, className: "note-color-red" },
    ]);
    // 記法の両端も「触れている」
    expect(marks(DOC, OPEN)).toHaveLength(1);
    expect(marks(DOC, CLOSE + 1)).toHaveLength(1);
  });

  test("選択が掛かっていても記法を出す", () => {
    expect(marks(DOC, 0, BODY + 1)).toHaveLength(1);
  });

  test("日本語の名前と蛍光ペン", () => {
    // カーソルは 1 つ目の色の頭 (2 つ目は記法が隠れる)。色の装飾だけを見る
    expect(marks("{赤:a} {蛍光黄:b}", 0).filter((m) => m.className)).toEqual([
      { from: 3, to: 4, className: "note-color-red" },
      { from: 11, to: 12, className: "note-marker-yellow" },
    ]);
  });

  test("コードの中は装飾しない", () => {
    expect(marks("`{red:x}` と\n\n```\n{red:y}\n```\n", 0)).toEqual([]);
  });

  test("数式の中の波括弧は閉じと数えない", () => {
    const doc = "{red:$\\frac{a}{b}$ です} 後ろ";
    const [, body] = marks(doc, doc.length);
    expect(body).toMatchObject({ from: 5, to: doc.indexOf("}", doc.indexOf("で")) });
  });

  test("記法の無い本文は空", () => {
    expect(marks("ただの文", 0)).toEqual([]);
  });
});
