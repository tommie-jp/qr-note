// 書式メニューの「文字の色」「蛍光ペン」— 選択範囲に `{red:文字}` を付け外しする
// (docs/132-文字色計画.md §5)。
//
// markdownFormat.ts と同じ層: EditorState を読んで TransactionSpec を返すだけで、
// view も DOM も触らない。記法の規則 (どこからどこまでが色か) は
// @/lib/markdown/textColor の 1 本に借りる — ここで別の正規表現を持つと、
// 閲覧で色になる範囲と、押して外れる範囲が食い違う。

import { syntaxTree } from "@codemirror/language";
import type { EditorState, Line, TransactionSpec } from "@codemirror/state";
import { inlineMathRanges } from "@/lib/markdown/memoSummary";
import {
  findTextStyles,
  type SkipRange,
  type TextStyle,
  type TextStyleSpan,
} from "@/lib/markdown/textColor";

interface Change {
  from: number;
  to?: number;
  insert?: string;
}

// 行頭の記法 (字下げ・`#`・`-`・`>`) の長さを返す関数。markdownFormat が渡す
// (行の割り方をここに写すと、箇条書きの記法を足したときに片方だけ古くなる)
export type ContentStartOf = (lineText: string) => number;

// インラインコード (`...`)。中は記法にしない
const INLINE_CODE = /`[^`\n]*`/g;

// 複数行のコード (フェンス・字下げ) の構文ノード
const CODE_BLOCK_NODES = new Set(["FencedCode", "CodeBlock"]);

// その行がコードブロックの中か。構文木に聞く (行の文字だけでは判らない)
export function isCodeLine(state: EditorState, line: Line): boolean {
  const inner = syntaxTree(state).resolveInner(line.from, 1);
  for (let node: typeof inner | null = inner; node !== null; node = node.parent) {
    if (CODE_BLOCK_NODES.has(node.name)) {
      return true;
    }
  }
  return false;
}

// 行の中で、色の走査が中を見ない範囲 (数式とインラインコード。行頭からの位置)。
// ライブプレビュー (textColorMarks.ts) と同じ見方
function skipRangesOf(lineText: string): SkipRange[] {
  const math = inlineMathRanges(lineText).map(({ start, end }) => ({
    from: start,
    to: end,
  }));
  const code = [...lineText.matchAll(INLINE_CODE)].map((m) => ({
    from: m.index,
    to: m.index + m[0].length,
  }));
  return [...math, ...code];
}

// その行の色・蛍光ペン (本文全体での位置)。コードブロックの行には無い
function spansOnLine(state: EditorState, line: Line): TextStyleSpan[] {
  if (isCodeLine(state, line)) {
    return [];
  }
  return findTextStyles(line.text, skipRangesOf(line.text)).map((span) => ({
    ...span,
    start: span.start + line.from,
    end: span.end + line.from,
    bodyStart: span.bodyStart + line.from,
    bodyEnd: span.bodyEnd + line.from,
  }));
}

function unwrap(span: TextStyleSpan): Change[] {
  return [
    { from: span.start, to: span.bodyStart },
    { from: span.bodyEnd, to: span.end },
  ];
}

// 色名だけを差し替える (`{` と `:` の間)。入れ子にはしない
function rename(span: TextStyleSpan, style: TextStyle): Change[] {
  return [{ from: span.start + 1, to: span.bodyStart - 1, insert: style.key }];
}

function opener(style: TextStyle): string {
  return `{${style.key}:`;
}

// 選択が無いとき。**色の中にカーソルがあれば、その色を替える・外す** —
// スマホでは範囲を選ぶより 1 回触るほうが楽なので
function styleAtCursor(state: EditorState, style: TextStyle | null): TransactionSpec {
  const pos = state.selection.main.from;
  const span = spansOnLine(state, state.doc.lineAt(pos)).find(
    (s) => pos >= s.start && pos <= s.end,
  );
  if (span !== undefined) {
    const same = style === null || span.style === style;
    return { changes: same ? unwrap(span) : rename(span, style) };
  }
  if (style === null) {
    return {};
  }
  // 記法だけ置いて、間にカーソルを入れる (続けて打てる)
  const open = opener(style);
  return {
    changes: { from: pos, insert: `${open}}` },
    selection: { anchor: pos + open.length },
  };
}

// 選択を行ごとに切った 1 行ぶん
interface Segment {
  from: number;
  to: number;
  // 丸ごと入っている色 (中身だけ・記法ごと・中身の一部、のどれでも)
  inside: TextStyleSpan | null;
  // 選択の中に丸ごと入っている色 (包む前に外す)
  contained: TextStyleSpan[];
}

// 行の中で選択が掛かる範囲。行頭の記法は外に残す (`{red:# 見出し}` にすると
// 見出しでなくなる)。色の境目を半端にまたぐ選択は null — 包むと入れ子に
// なって、最初の `}` で切れる
// 選んだ範囲に、色の記法でない波括弧が残るか (数式・コードの中は数えない)。
// 残るものを包むと、記法の規則 (中に `{` `}` は書けない) で色にならず、
// 押すたびに `{red:{red:…}}` と記法だけが積み重なる
function hasLooseBrace(
  line: Line,
  from: number,
  to: number,
  contained: readonly TextStyleSpan[],
): boolean {
  const skip = skipRangesOf(line.text);
  for (let pos = from; pos < to; pos++) {
    const char = line.text[pos - line.from];
    if (char !== "{" && char !== "}") {
      continue;
    }
    const at = pos - line.from;
    const isSkipped = skip.some((r) => at >= r.from && at < r.to);
    const isNotation = contained.some(
      (s) => (pos >= s.start && pos < s.bodyStart) || pos === s.bodyEnd,
    );
    if (!isSkipped && !isNotation) {
      return true;
    }
  }
  return false;
}

function segmentOf(
  state: EditorState,
  line: Line,
  selFrom: number,
  selTo: number,
  contentStartOf: ContentStartOf,
): Segment | null {
  const from = Math.max(selFrom, line.from + contentStartOf(line.text));
  const to = Math.min(selTo, line.to);
  if (from >= to || line.text.slice(from - line.from, to - line.from).trim() === "") {
    return null;
  }
  const spans = spansOnLine(state, line);
  const inside = spans.find((s) => s.start <= from && to <= s.end) ?? null;
  if (inside !== null) {
    return { from, to, inside, contained: [] };
  }
  const isContained = (s: TextStyleSpan) => from <= s.start && s.end <= to;
  const crossing = spans.some((s) => s.start < to && s.end > from && !isContained(s));
  const contained = spans.filter(isContained);
  if (crossing || isCodeLine(state, line) || hasLooseBrace(line, from, to, contained)) {
    return null;
  }
  return { from, to, inside: null, contained };
}

function segmentsOf(state: EditorState, contentStartOf: ContentStartOf): Segment[] {
  const { from, to } = state.selection.main;
  const first = state.doc.lineAt(from).number;
  const last = state.doc.lineAt(to).number;
  const segments: Segment[] = [];
  for (let n = first; n <= last; n++) {
    const segment = segmentOf(state, state.doc.line(n), from, to, contentStartOf);
    if (segment !== null) {
      segments.push(segment);
    }
  }
  return segments;
}

function segmentChanges(segment: Segment, style: TextStyle | null): Change[] {
  const { inside } = segment;
  if (inside !== null) {
    if (style === null) {
      return unwrap(inside);
    }
    return inside.style === style ? [] : rename(inside, style);
  }
  const stripped = segment.contained.flatMap(unwrap);
  if (style === null) {
    return stripped;
  }
  return [
    { from: segment.from, insert: opener(style) },
    ...stripped,
    { from: segment.to, insert: "}" },
  ];
}

// 色・蛍光ペンの付け外し。style が null なら「なし」(外すだけ)。
//
// **同じ色をもう一度押すと外れる。** 複数行では、全部の行が既にその色のとき
// だけ外す (一部だけ付いた選択では「揃う」ほうが期待に近い。行頭記法の
// 付け外しと同じ考え)
export function toggleTextStyle(
  state: EditorState,
  style: TextStyle | null,
  contentStartOf: ContentStartOf,
): TransactionSpec {
  const { from, to, empty } = state.selection.main;
  if (empty) {
    return styleAtCursor(state, style);
  }
  const segments = segmentsOf(state, contentStartOf);
  const removing =
    style === null || segments.every((segment) => segment.inside?.style === style);
  const changes = segments.flatMap((segment) =>
    segmentChanges(segment, removing ? null : style),
  );
  if (changes.length === 0) {
    return {};
  }
  // 選択は中身のまま残す (続けて別の色・書式を掛けられる)
  const changeSet = state.changes(changes);
  const anchor = changeSet.mapPos(from, 1);
  return {
    changes,
    selection: { anchor, head: Math.max(anchor, changeSet.mapPos(to, -1)) },
  };
}
