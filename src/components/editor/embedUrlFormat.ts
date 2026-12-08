// 外部の画像・動画の URL を `![](url)` (表示する記法) に包む・外す操作
// (docs/133-外部メディア表示計画.md §4)。
//
// 素の URL は閲覧でリンクのまま描く。表示したい URL だけを記法で包むので、
// その手間をここで埋める — 貼り付けたとき (§4-1) と、書式メニューの「URL を表示」(§4-3)。
//
// markdownFormat.ts と同じく EditorState を読んで TransactionSpec を返すだけの層で、
// view も DOM も触らない (vitest が node 環境のため)。
import { isolateHistory } from "@codemirror/commands";
import type { EditorState, TransactionSpec } from "@codemirror/state";
import { externalImageMarkup } from "@/lib/editor/dropFiles";
import { isCodeLine } from "./textColorFormat";

// 行の中の範囲 (行頭からの位置)。end は含まない
interface Span {
  start: number;
  end: number;
}

// インラインコード。中の URL は記法ではなく文字なので触らない
const INLINE_CODE = /`[^`\n]*`/g;

// 表示する記法になっている外部 URL。自前の添付 (`/api/images/…`) は
// 相対パスなのでここに掛からない — 外すと添付が本文から見えなくなるので、それでよい
const EMBEDDED_RE = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;

// リンクの記法 `[ラベル](https://…)`。直前が `!` のもの (表示の記法) は除く。
// http: は表示に切り替えても CSP で読めない (閲覧ではリンクのまま) ので対象にしない
const LINK_RE = /(?<!!)\[([^\]]*)\]\((https:\/\/[^)\s]+)\)/g;

// 素の URL (https だけ。http: は LINK_RE と同じ理由で包まない)。
// 引用符・山括弧・角括弧は URL の外と見る (記法や文の区切りのほうが多い)。
// 丸括弧は**対になっている物だけ** URL に含める — Wikipedia の画像
// (`…/Foo_(bar).png`) を途中で切らないため。GFM の自動リンクと同じ考え方で、
// 対の無い `)` (文の括弧閉じ) は外に残る。包むときは %28 / %29 にする
const BARE_URL_RE = /https:\/\/(?:[^\s<>()[\]`"']|\([^\s<>()[\]`"']*\))+/g;

// 何かの記法か URL の上にカーソルがあるかを見るための一覧。上の 3 つに当たらなかった
// のにここに触れているなら、それは触ってはいけない物 (自前の添付・`<url>`・引用符の中の
// URL・http の URL) なので、骨組みを差し込まない
const ANY_SYNTAX_RE = /!?\[[^\]]*\]\([^)]*\)|<[^>\s]+>|https?:\/\/\S+/g;

// 文の終わりに付いた句読点は URL に含めない (「…を見て https://x/a.png。」)
const TRAILING_PUNCT_RE = /[.,;:!?、。」』）]+$/;

// 直前にあると「既に何かの記法の中」と見る文字。`![](|)` の括弧の中に貼った URL を
// もう一度包まない、`<https://…>` や引用符の中の URL を包まない、のため
const OPENERS = new Set(["(", "<", "[", '"', "'", "`"]);

// 書式メニューで何も無い所を押したときに入れる骨組み。括弧の中にカーソルを置く
const EMPTY_EMBED = "![]()";
const EMPTY_EMBED_CURSOR = 4;

function inlineCodeSpans(text: string): Span[] {
  return [...text.matchAll(INLINE_CODE)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
  }));
}

function inCode(code: readonly Span[], span: Span): boolean {
  return code.some((c) => c.start <= span.start && span.end <= c.end);
}

// 選択 (カーソルなら幅 0) が範囲に触れているか。端にカーソルがあるときも含める —
// URL を貼った直後のカーソルは URL の末尾にある
function touches(span: Span, sel: Span): boolean {
  return span.start <= sel.end && sel.start <= span.end;
}

// その行で、選択に触れている最初の一致 (インラインコードの中は除く)
function findTouching(
  text: string,
  re: RegExp,
  sel: Span,
  code: readonly Span[],
): RegExpExecArray | null {
  for (const m of text.matchAll(re)) {
    const span = { start: m.index, end: m.index + m[0].length };
    if (touches(span, sel) && !inCode(code, span)) {
      return m as RegExpExecArray;
    }
  }
  return null;
}

// 選択に触れている素の URL (末尾の句読点を除いた範囲)
function findBareUrl(text: string, sel: Span, code: readonly Span[]): Span | null {
  for (const m of text.matchAll(BARE_URL_RE)) {
    const url = m[0].replace(TRAILING_PUNCT_RE, "");
    const span = { start: m.index, end: m.index + url.length };
    if (OPENERS.has(text[span.start - 1] ?? "") || inCode(code, span)) {
      continue;
    }
    if (touches(span, sel)) {
      return span;
    }
  }
  return null;
}

// 範囲を差し替え、カーソルを差し替えた物の後ろへ置く
function replaceSpan(lineFrom: number, span: Span, insert: string): TransactionSpec {
  const from = lineFrom + span.start;
  return {
    changes: { from, to: lineFrom + span.end, insert },
    selection: { anchor: from + insert.length },
  };
}

// 書式メニューの「URL を表示」(docs/133 §4-3)。カーソルのある行で、次の順に探して
// 最初に当たった物を変える:
//
// 1. 表示の記法 `![ラベル](url)` → 外す (ラベルがあればリンク `[ラベル](url)`、無ければ素の URL)
// 2. リンク `[ラベル](url)` → 先頭に `!` を足して表示にする
// 3. 素の URL → `![](url)` に包む
// 4. どれでもなく選択が空 → `![]()` を入れ、括弧の中にカーソルを置く (続けて貼る)
//
// コードの行・インラインコードの中は対象にしない
export function toggleEmbedUrl(state: EditorState): TransactionSpec {
  const { from, to, empty } = state.selection.main;
  const line = state.doc.lineAt(from);
  if (isCodeLine(state, line)) {
    return {};
  }
  const sel = { start: from - line.from, end: Math.min(to, line.to) - line.from };
  const code = inlineCodeSpans(line.text);
  const embedded = findTouching(line.text, EMBEDDED_RE, sel, code);
  if (embedded !== null) {
    const [whole, label, url] = embedded;
    const span = { start: embedded.index, end: embedded.index + whole.length };
    return replaceSpan(line.from, span, label === "" ? url : `[${label}](${url})`);
  }
  const link = findTouching(line.text, LINK_RE, sel, code);
  if (link !== null) {
    const span = { start: link.index, end: link.index + link[0].length };
    return replaceSpan(line.from, span, `!${link[0]}`);
  }
  const bare = findBareUrl(line.text, sel, code);
  if (bare !== null) {
    const url = line.text.slice(bare.start, bare.end);
    return replaceSpan(line.from, bare, externalImageMarkup(url));
  }
  if (!empty || inCode(code, sel) || findTouching(line.text, ANY_SYNTAX_RE, sel, []) !== null) {
    return {};
  }
  return {
    changes: { from, insert: EMPTY_EMBED },
    selection: { anchor: from + EMPTY_EMBED_CURSOR },
  };
}

// 貼り付けた URL を包んでよい位置か (docs/133 §4-1)。コードの中と、
// 何かの記法の開きの直後 (`![](|)` の中など) では包まない
export function canWrapPasteAt(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos);
  if (isCodeLine(state, line)) {
    return false;
  }
  const rel = pos - line.from;
  if (OPENERS.has(line.text[rel - 1] ?? "")) {
    return false;
  }
  return !inlineCodeSpans(line.text).some((c) => c.start < rel && rel < c.end);
}

// 貼り付けを 2 手に分ける。1 手目で貼った文字をそのまま入れ、2 手目でその中の URL を
// `![](url)` に包む。2 手目は履歴を分ける (isolateHistory) ので、undo 1 回で素の URL に
// 戻り、もう 1 回で貼る前に戻る。包まれたくなかった URL を、記法を消さずに戻せる。
//
// pasted は貼った文字そのもの、url はその中の URL (pastedMediaUrl が前後の空白を除いた物)。
// 前後の空白 (行ごとコピーした末尾の改行など) は記法の外にそのまま残す
export function pasteMediaSpecs(
  state: EditorState,
  pasted: string,
  url: string,
): [TransactionSpec, TransactionSpec] {
  const { from, to } = state.selection.main;
  const urlFrom = from + Math.max(pasted.indexOf(url), 0);
  const markup = externalImageMarkup(url);
  const end = from + pasted.length - url.length + markup.length;
  return [
    {
      changes: { from, to, insert: pasted },
      selection: { anchor: from + pasted.length },
      userEvent: "input.paste",
      scrollIntoView: true,
    },
    {
      changes: { from: urlFrom, to: urlFrom + url.length, insert: markup },
      selection: { anchor: end },
      annotations: isolateHistory.of("full"),
      scrollIntoView: true,
    },
  ];
}
