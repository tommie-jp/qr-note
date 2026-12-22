import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ConnectWindowPanel } from "./ConnectWindowPanel";

const URL_ = `https://qr.example/api/mcp/${"0f".repeat(32)}`;

test("受付が閉じていて接続も無いときは、開く釦だけを出す", () => {
  // Act
  const html = renderToStaticMarkup(<ConnectWindowPanel openUntil={null} connections={0} url={URL_} />);

  // Assert
  expect(html).toContain("受付は閉じています");
  expect(html).toContain("受付を開く (10 分)");
  expect(html).not.toContain("受付を閉じる");
  expect(html).toContain("接続はありません");
  expect(html).not.toContain("すべての接続を切る");
  // 接続が無くても、URL が漏れた恐れがあるときに作り直せる
  expect(html).toContain("URL を作り直す");
});

test("受付が開いているときは、閉じる時刻と閉じる釦だけを出す", () => {
  // Act
  const html = renderToStaticMarkup(
    <ConnectWindowPanel openUntil="2026-12-14 12:10" connections={0} url={URL_} />,
  );

  // Assert
  expect(html).toContain("2026-12-14 12:10 まで");
  expect(html).toContain("受付を閉じる");
  // 開いている間は延ばせない (開く釦を出さない)
  expect(html).not.toContain("受付を開く");
});

test("接続があるときは、件数と「すべての接続を切る」を出す", () => {
  // Act
  const html = renderToStaticMarkup(<ConnectWindowPanel openUntil={null} connections={2} url={URL_} />);

  // Assert
  expect(html).toContain("2 件の接続があります");
  expect(html).toContain("すべての接続を切る");
  // 切る釦が URL の作り直しを兼ねる
  expect(html).not.toContain("URL を作り直す");
});

test("接続の URL とコピーの釦を出し、人に教えないよう注意する", () => {
  // Act
  const html = renderToStaticMarkup(<ConnectWindowPanel openUntil={null} connections={0} url={URL_} />);

  // Assert
  expect(html).toContain(URL_);
  expect(html).toContain("接続の URLをコピー");
  expect(html).toContain("人に教えないでください");
});
