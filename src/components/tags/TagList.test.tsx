import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { TagList } from "./TagList";

const TAGS = [
  { tag: "電験三種", count: 30 },
  { tag: "npn", count: 3 },
];

test("タグを件数つきの検索リンクとして並べる", () => {
  // Act
  const html = renderToStaticMarkup(<TagList tags={TAGS} total={2} />);

  // Assert
  expect(html).toContain(`href="/?q=${encodeURIComponent("#電験三種")}"`);
  expect(html).toContain(`href="/?q=${encodeURIComponent("#npn")}"`);
  expect(html).toContain("#npn");
  expect(html).toContain(">30<");
  expect(html).toContain("2 件");
});

test("絞り込んでいる間は「一致した数 / 総数」を出す", () => {
  // Act
  const html = renderToStaticMarkup(<TagList tags={TAGS.slice(1)} total={1581} />);

  // Assert
  expect(html).toContain("1 / 1581 件");
  expect(html).not.toContain("電験三種");
});

test("一致が無ければその旨を出し、リンクは描かない", () => {
  // Act
  const html = renderToStaticMarkup(<TagList tags={[]} total={2} />);

  // Assert
  expect(html).toContain("一致するタグがありません。");
  expect(html).not.toContain("<a ");
});

test("タグが 1 つも無いときは、まだ無いと伝える", () => {
  // Act
  const html = renderToStaticMarkup(<TagList tags={[]} total={0} />);

  // Assert
  expect(html).toContain("タグはまだありません。");
});
