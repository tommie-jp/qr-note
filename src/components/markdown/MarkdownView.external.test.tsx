import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { MarkdownView } from "./MarkdownView";

// 外部 URL の画像記法 (docs/133-外部メディア表示計画.md §3)。
// ZoomableImage が useRouter を呼ぶので差し替える (MarkdownView.test.tsx と同じ)
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
}));

const render = (markdown: string) =>
  renderToStaticMarkup(<MarkdownView markdown={markdown} />);

test("外部の画像は直リンクで描き、参照元を渡さない", () => {
  const html = render("![写真](https://example.com/a.png)");
  expect(html).toContain('src="https://example.com/a.png"');
  expect(html).toContain('referrerPolicy="no-referrer"');
  expect(html).toContain("data-zoomable");
});

test("自前の添付画像には referrerPolicy を付けない", () => {
  const html = render("![](/api/images/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b.png)");
  expect(html).not.toContain("referrerPolicy");
});

test("外部の動画は poster を取りに行かず、最初のコマの指定を足す", () => {
  const html = render("![|300](https://example.com/v.mp4)");
  expect(html).toContain('<video');
  expect(html).toContain('src="https://example.com/v.mp4#t=0.001"');
  expect(html).not.toContain("poster=");
  expect(html).toContain("max-width:300px");
  expect(html).toContain("元を開く");
  expect(html).not.toContain("共有");
});

test("外部の webm は動画として描く", () => {
  const html = render("![](https://example.com/clip.webm)");
  expect(html).toContain("<video");
});

test("外部の音声は audio と元を開くリンク", () => {
  const html = render("![曲](https://example.com/a.mp3)");
  expect(html).toContain('<audio');
  expect(html).toContain('src="https://example.com/a.mp3"');
  expect(html).toContain("元を開く");
});

test("外部の PDF はページ内ビューアではなくリンク", () => {
  const html = render("![仕様書](https://example.com/spec.pdf)");
  expect(html).toContain('href="https://example.com/spec.pdf"');
  expect(html).toContain('rel="noreferrer"');
  expect(html).toContain(">仕様書</a>");
});

test("http の URL は表示せずリンクにする (CSP で読めない)", () => {
  const html = render("![](http://example.com/a.png)");
  expect(html).not.toContain("<img");
  expect(html).toContain('href="http://example.com/a.png"');
});

test("素の URL は画像にせずリンクのまま", () => {
  const html = render("https://example.com/a.png");
  expect(html).not.toContain("<img");
  expect(html).toContain('href="https://example.com/a.png"');
});

// §9 — 拡張子で形式が決まらない URL
test("X の投稿は実体を引く間の表示を出す (サーバー描画では引かない)", () => {
  const html = render("![](https://x.com/someone/status/2127885502342636018/video/1)");
  expect(html).toContain("X の投稿を読み込み中");
  expect(html).not.toContain("<img");
});

test("拡張子の無い URL はまず画像として読ませる", () => {
  const html = render("![](https://cdn.example.com/photo?w=800)");
  expect(html).toContain('src="https://cdn.example.com/photo?w=800"');
  expect(html).toContain('referrerPolicy="no-referrer"');
});
