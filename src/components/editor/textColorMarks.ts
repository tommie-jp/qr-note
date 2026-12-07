// ライブプレビュー中、文字の色・蛍光ペン `{red:文字}` を色付きで見せる
// CodeMirror 拡張 (docs/132-文字色計画.md §6)。
//
// 数式・表と同じく**本文は書き換えない**。中身に色の class を掛け、記法
// (`{red:` と `}`) は隠す。選択が触れている間だけ記法を出す — そのときも
// 中身の色は付けたままにする (直している最中に色が消えると、どの色を
// 直しているのか判らなくなる)。
//
// **class は閲覧側と同じ** (@/lib/markdown/textColor の className)。色の定義は
// globals.css の 1 か所で済む。
//
// 見つけ方も閲覧と揃える: コード (フェンス・インライン) の中は記法にせず、
// 数式の中の波括弧は閉じと数えない。

import {
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { inlineMathRanges } from "@/lib/markdown/memoSummary";
import { findTextStyles, type SkipRange } from "@/lib/markdown/textColor";
import { blockMathRanges, codeRanges } from "./mathBlocks";

// 記法を隠す装飾。中身は持たない (置き換え先が空 = 見えなくなるだけ)
const HIDDEN = Decoration.replace({});

function skipRanges(state: EditorState, doc: string): SkipRange[] {
  const math = [...blockMathRanges(doc), ...inlineMathRanges(doc)].map(
    ({ start, end }) => ({ from: start, to: end }),
  );
  return [...codeRanges(state), ...math];
}

export function buildTextColorMarks(state: EditorState): DecorationSet {
  const doc = state.doc.toString();
  // 記法の無い本文 (大多数) は構文木も見ずに抜ける
  if (!doc.includes("{")) {
    return Decoration.none;
  }
  const { from: selFrom, to: selTo, empty: isCursor } = state.selection.main;
  const ranges: Range<Decoration>[] = [];

  for (const span of findTextStyles(doc, skipRanges(state, doc))) {
    ranges.push(
      Decoration.mark({ class: span.style.className }).range(
        span.bodyStart,
        span.bodyEnd,
      ),
    );
    // 数式・表と同じ判定 (tableBlocks.ts に理由)
    const touching = isCursor
      ? selFrom >= span.start && selFrom <= span.end
      : selFrom < span.end && selTo > span.start;
    if (!touching) {
      ranges.push(
        HIDDEN.range(span.start, span.bodyStart),
        HIDDEN.range(span.bodyEnd, span.end),
      );
    }
  }
  return Decoration.set(ranges, true);
}

const textColorMarksField = StateField.define<DecorationSet>({
  create: buildTextColorMarks,
  update(deco, tr) {
    return tr.docChanged || tr.selection ? buildTextColorMarks(tr.state) : deco;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function textColorMarks(): Extension {
  return textColorMarksField;
}
