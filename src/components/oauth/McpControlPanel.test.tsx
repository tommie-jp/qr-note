import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { McpControlPanel } from "./McpControlPanel";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const render = (stopped: boolean, readOnly: "manual" | "limit" | null) =>
  renderToStaticMarkup(<McpControlPanel stopped={stopped} readOnly={readOnly} />);

test("動いているときは、緊急停止と読み取り専用にする釦を出す", () => {
  const html = render(false, null);

  expect(html).toContain("緊急停止");
  expect(html).toContain("読み取り専用にする");
  expect(html).not.toContain("停止を解く");
});

test("停止中は、停止中と言い、解く釦を出す", () => {
  const html = render(true, null);

  expect(html).toContain("緊急停止中");
  expect(html).toContain("停止を解く");
});

test("上限で読み取り専用になったときは、理由と解く釦を出す", () => {
  const html = render(false, "limit");

  expect(html).toContain("上限");
  expect(html).toContain("書き込みを許す");
  expect(html).not.toContain("読み取り専用にする");
});
