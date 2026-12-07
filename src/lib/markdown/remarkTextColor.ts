import type {
  Emphasis,
  Link,
  Parent,
  PhrasingContent,
  Root,
  RootContent,
  Text,
} from "mdast";
import { findAnswerSpoilers } from "@/lib/vocab/answerSpoiler";
import {
  findTextStyleOpeners,
  type TextStyle,
  type TextStyleOpener,
} from "./textColor";

// 本文中の `{red:文字}` / `{蛍光黄:文字}` を、色の class を持つ span に変える
// remark プラグイン (docs/132-文字色計画.md §3-2)。
//
// **同じ親の子の並びの中で対を探す。** 答え隠し (`||答え||`) は text ノード
// 1 つの中だけを見るが、こちらは開きと閉じの間に太字・コード・数式が
// 挟まっても成立させる (`{red:**太字**}`) — 「赤い太字」が書けないと
// 色の記法として使いにくい。
//
// 規則は textColor.ts と同じ: 同じ行の最初の `}` で閉じる・中に `{` は
// 書けない・中身が空なら文字のまま。コードと数式は text ノードではないので、
// その中の波括弧は自然と数えない。
//
// NOTE_REMARK_PLUGINS の**末尾** (remarkBreaks の後) に置くこと。改行が break
// ノードになった後なので、「行をまたがない」を「break を越えない」で書ける。
//
// **答え隠し (`||答え||`) の中の記法は触らない。** このプラグインは、使う側が
// 後ろに足す答え隠し (remarkAnswerSpoiler) より先に走る。あちらは text ノード
// 1 つの中だけを見るので、ここで `||{red:答え}||` の text を割ると答え隠しが
// 掛からず、**隠したはずの答えが見えてしまう**。開きか閉じが答え隠しの中に
// あるものは文字のまま残す (答えの中では色にならない)。逆向きの
// `{red:語 ||答え||}` は丸ごと包むので、答え隠しは中でそのまま効く。
// 並びを「答え隠しの後」にしないのは、タグのリンク (remarkTagLinks) を色の
// 中にも掛けるため — あちらは色の後に走る必要があり、答え隠しよりは前にある。

const BRACE = /[{}]/;

// 閉じを探すときに、中の波括弧を見ないノード (中身がコード・TeX)
const OPAQUE_TYPES = new Set(["inlineCode", "inlineMath", "code", "math", "html"]);

function isText(node: RootContent | undefined): node is Text {
  return node?.type === "text";
}

function hasChildren(node: unknown): node is Parent {
  return (
    typeof node === "object" &&
    node !== null &&
    Array.isArray((node as Parent).children)
  );
}

// 太字などの中の文字に波括弧があるか。あれば閉じを諦める — 編集画面は
// 行の文字だけで同じ規則を見るので、ここだけ通すと閲覧と編集で食い違う
function containsBrace(node: RootContent): boolean {
  if (isText(node)) {
    return BRACE.test(node.value);
  }
  if (OPAQUE_TYPES.has(node.type) || !hasChildren(node)) {
    return false;
  }
  return node.children.some(containsBrace);
}

// data.hName で出力する要素を span に差し替える (remarkAnswerSpoiler と同じ作法。
// mdast に自作の種類を足さないため、型は emphasis を借りる)
function styleNode(style: TextStyle, children: PhrasingContent[]): Emphasis {
  return {
    type: "emphasis",
    data: {
      hName: "span",
      hProperties: { className: [style.className] },
    },
    children,
  };
}

interface Closer {
  // 閉じ `}` のある text ノードの番号と、その中の位置
  index: number;
  offset: number;
}

// 文字の中の最初の波括弧。`}` ならその位置、`{` なら -1 (閉じ無し)、
// どちらも無ければ null
function firstBrace(value: string, from: number): number | null {
  const found = BRACE.exec(value.slice(from));
  if (found === null) {
    return null;
  }
  return found[0] === "}" ? from + found.index : -1;
}

function findCloser(
  nodes: readonly RootContent[],
  index: number,
  from: number,
): Closer | null {
  for (let i = index; i < nodes.length; i++) {
    const node = nodes[i];
    if (isText(node)) {
      const offset = firstBrace(node.value, i === index ? from : 0);
      if (offset !== null) {
        return offset < 0 ? null : { index: i, offset };
      }
      continue;
    }
    // 改行 (remarkBreaks が置いた break) は越えない
    if (node.type === "break" || containsBrace(node)) {
      return null;
    }
  }
  return null;
}

function textNode(value: string): Text[] {
  return value === "" ? [] : [{ type: "text", value }];
}

// 開きから閉じまでの中身 (記法を除く)
function bodyBetween(
  nodes: readonly RootContent[],
  index: number,
  opener: TextStyleOpener,
  closer: Closer,
): PhrasingContent[] {
  const first = nodes[index] as Text;
  if (closer.index === index) {
    return textNode(first.value.slice(opener.end, closer.offset));
  }
  const last = nodes[closer.index] as Text;
  return [
    ...textNode(first.value.slice(opener.end)),
    ...(nodes.slice(index + 1, closer.index) as PhrasingContent[]),
    ...textNode(last.value.slice(0, closer.offset)),
  ];
}

// 文字の中のその位置が、答え隠し (`||…||`) の範囲に入っているか
function isInsideSpoiler(value: string, pos: number): boolean {
  return findAnswerSpoilers(value).some(
    ({ start, length }) => pos >= start && pos < start + length,
  );
}

interface Found {
  opener: TextStyleOpener;
  closer: Closer;
  body: PhrasingContent[];
}

// index 番目の text ノードの中で、閉じまで揃った最初の色を返す
function findStyled(nodes: readonly RootContent[], index: number): Found | null {
  const node = nodes[index];
  if (!isText(node)) {
    return null;
  }
  for (const opener of findTextStyleOpeners(node.value)) {
    if (isInsideSpoiler(node.value, opener.start)) {
      continue;
    }
    const closer = findCloser(nodes, index, opener.end);
    if (
      closer === null ||
      isInsideSpoiler((nodes[closer.index] as Text).value, closer.offset)
    ) {
      continue;
    }
    const body = bodyBetween(nodes, index, opener, closer);
    // 中身が空 (`{red:}`) は文字のまま
    if (body.length > 0) {
      return { opener, closer, body };
    }
  }
  return null;
}

// 裸の URL (GFM の自動リンク) で、末尾に `}` を取り込んだもの。
// `{red:https://example.com}` と書くと、自動リンクが閉じの `}` まで URL と
// 読む。そのままだと色が閉じず、リンク先にも `}` が付く
function isAutolinkWithBrace(node: RootContent): node is Link {
  if (node.type !== "link" || node.children.length !== 1) {
    return false;
  }
  const [text] = node.children;
  return (
    isText(text) &&
    // 自動リンクは表示の文字と URL が同じ (`[文字](url)` と書いたリンクは触らない)
    text.value === node.url &&
    text.value.endsWith("}") &&
    !BRACE.test(text.value.slice(0, -1))
  );
}

// 色の開きより後ろにある自動リンクから、取り込まれた `}` を外へ出す。
// 開きが無い所では触らない (色と関係ない本文の URL は今までどおり)
function releaseAutolinkBraces(children: readonly RootContent[]): RootContent[] {
  const out: RootContent[] = [];
  let hasOpener = false;
  for (const node of children) {
    if (hasOpener && isAutolinkWithBrace(node)) {
      const url = node.url.slice(0, -1);
      out.push(
        { ...node, url, children: [{ type: "text", value: url }] },
        { type: "text", value: "}" },
      );
      continue;
    }
    hasOpener ||= isText(node) && findTextStyleOpeners(node.value).length > 0;
    out.push(node);
  }
  return out;
}

// 子の並びを左から見て、色の対を 1 つの入れ物に包む
function wrapStyles(children: readonly RootContent[]): RootContent[] {
  const nodes = releaseAutolinkBraces(children);
  const out: RootContent[] = [];
  let index = 0;
  while (index < nodes.length) {
    const found = findStyled(nodes, index);
    if (found === null) {
      // 閉じの後ろに何も残らなかった空の文字は捨てる
      const node = nodes[index];
      if (!isText(node) || node.value !== "") {
        out.push(node);
      }
      index++;
      continue;
    }
    const { opener, closer, body } = found;
    out.push(...textNode((nodes[index] as Text).value.slice(0, opener.start)));
    out.push(styleNode(opener.style, body));
    // 閉じの後ろの文字は、続きとしてもう一度見る (同じ行に 2 つ目の色)
    const rest = (nodes[closer.index] as Text).value.slice(closer.offset + 1);
    nodes[closer.index] = { type: "text", value: rest };
    index = closer.index;
  }
  return out;
}

function transform(node: Parent): void {
  for (const child of node.children) {
    if (hasChildren(child)) {
      transform(child);
    }
  }
  node.children = wrapStyles(node.children);
}

export function remarkTextColor() {
  return (tree: Root): void => {
    transform(tree);
  };
}
