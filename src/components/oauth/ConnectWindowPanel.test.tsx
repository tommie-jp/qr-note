import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ConnectWindowPanel } from "./ConnectWindowPanel";

test("受付が閉じていて接続も無いときは、開く釦だけを出す", () => {
  // Act
  const html = renderToStaticMarkup(<ConnectWindowPanel openUntil={null} connections={0} />);

  // Assert
  expect(html).toContain("受付は閉じています");
  expect(html).toContain("受付を開く (10 分)");
  expect(html).not.toContain("受付を閉じる");
  expect(html).toContain("接続はありません");
  expect(html).not.toContain("すべての接続を切る");
});

test("受付が開いているときは、閉じる時刻と閉じる釦だけを出す", () => {
  // Act
  const html = renderToStaticMarkup(
    <ConnectWindowPanel openUntil="2026-12-14 12:10" connections={0} />,
  );

  // Assert
  expect(html).toContain("2026-12-14 12:10 まで");
  expect(html).toContain("受付を閉じる");
  // 開いている間は延ばせない (開く釦を出さない)
  expect(html).not.toContain("受付を開く");
});

test("接続があるときは、件数と「すべての接続を切る」を出す", () => {
  // Act
  const html = renderToStaticMarkup(<ConnectWindowPanel openUntil={null} connections={2} />);

  // Assert
  expect(html).toContain("2 件の接続があります");
  expect(html).toContain("すべての接続を切る");
});
