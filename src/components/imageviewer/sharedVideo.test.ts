// @vitest-environment node
import { beforeEach, expect, test, vi } from "vitest";

// 表と裏の 2 つの動画要素の入れ替えの規則 (docs/117 §8-11)。
// 実際に間が無くなるかはブラウザ側 (e2e/slideshow-video-gapless.spec.ts) で見る

// 動画要素の偽物。属性と load / play の呼び出しだけを持つ
class FakeVideo {
  private attrs = new Map<string, string>();
  muted = false;
  volume = 1;
  playsInline = false;
  controls = false;
  preload = "";
  className = "";
  load = vi.fn();
  play = vi.fn(() => Promise.reject(new Error("no source")));
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  set src(value: string) {
    this.attrs.set("src", value);
  }
}

vi.stubGlobal("window", {});
vi.stubGlobal("document", { createElement: () => new FakeVideo() });

type SharedVideo = typeof import("./sharedVideo");
let mod: SharedVideo;

beforeEach(async () => {
  // 要素はモジュールが抱えるので、テストごとに読み直して空から始める
  vi.resetModules();
  mod = await import("./sharedVideo");
});

test("裏に読ませた動画を出すときは、表と裏を入れ替えてその要素を返す", () => {
  // Arrange
  const front = mod.sharedVideo();
  mod.prepareStandby("/a.mp4", null);

  // Act
  const claimed = mod.claimVideo("/a.mp4");

  // Assert
  expect(claimed).not.toBe(front);
  expect(claimed.getAttribute("src")).toBe("/a.mp4");
  expect(mod.sharedVideo()).toBe(claimed);
});

test("入れ替えた古い表が次の裏になる", () => {
  // Arrange
  const first = mod.sharedVideo();
  mod.prepareStandby("/a.mp4", null);
  mod.claimVideo("/a.mp4");

  // Act
  mod.prepareStandby("/b.mp4", null);

  // Assert
  expect(first.getAttribute("src")).toBe("/b.mp4");
});

test("裏が別の動画なら入れ替えず、表を返す", () => {
  // Arrange
  const front = mod.sharedVideo();
  mod.prepareStandby("/a.mp4", null);

  // Act
  const claimed = mod.claimVideo("/b.mp4");

  // Assert
  expect(claimed).toBe(front);
});

test("裏に読ませても表には触らない。裏は消音で読む", () => {
  // Arrange
  const front = mod.sharedVideo();
  front.setAttribute("src", "/now.mp4");

  // Act
  mod.prepareStandby("/next.mp4", null);
  const back = mod.claimVideo("/next.mp4");

  // Assert
  expect(front.getAttribute("src")).toBe("/now.mp4");
  expect(back.muted).toBe(true);
});

test("同じ動画を読ませ直しても、読み込みをやり直さない", () => {
  // Arrange
  mod.prepareStandby("/a.mp4", null);
  const setSrc = vi.spyOn(FakeVideo.prototype, "src", "set");

  // Act
  mod.prepareStandby("/a.mp4", null);

  // Assert
  expect(setSrc).not.toHaveBeenCalled();
  setSrc.mockRestore();
});

test("裏を空にすると src を外し、次の claimVideo は表を返す", () => {
  // Arrange
  const front = mod.sharedVideo();
  mod.prepareStandby("/a.mp4", null);

  // Act
  mod.clearStandby();

  // Assert
  expect(mod.claimVideo("/a.mp4")).toBe(front);
});

test("許可は表と裏の 2 つとも同じ操作の中で取る", () => {
  // Arrange
  const front = mod.sharedVideo() as unknown as FakeVideo;
  mod.prepareStandby("/a.mp4", null);
  const back = mod.claimVideo("/a.mp4") as unknown as FakeVideo;
  // claimVideo で入れ替わったので、いまの裏は front (空)
  back.load.mockClear();
  front.load.mockClear();

  // Act
  mod.unlockSharedVideo();

  // Assert
  expect(front.load).toHaveBeenCalledTimes(1);
  expect(back.load).toHaveBeenCalledTimes(1);
});

test("裏が次の動画を読んでいる間は、許可を取り直さない (読み込みを捨てない)", () => {
  // Arrange
  mod.sharedVideo();
  mod.prepareStandby("/next.mp4", null);
  const front = mod.sharedVideo() as unknown as FakeVideo;
  front.setAttribute("src", "/now.mp4");
  // 裏は claim しないと取り出せないので、入れ替え後に確かめる
  mod.unlockSharedVideo();
  mod.playSharedVideoNow();
  const back = mod.claimVideo("/next.mp4") as unknown as FakeVideo;

  // Assert
  expect(back).not.toBe(front);
  expect(back.load).not.toHaveBeenCalled();
});

test("入れ替えても音量は持ち越す", () => {
  // Arrange
  const front = mod.sharedVideo();
  front.volume = 0.3;
  mod.prepareStandby("/a.mp4", null);

  // Act
  const claimed = mod.claimVideo("/a.mp4");

  // Assert
  expect(claimed.volume).toBe(0.3);
});

test("裏がいま出す動画をまだ表に渡していなければ、次の動画で上書きしない", () => {
  // Arrange: 裏に B を読ませた後、B を出す前に C を読ませようとする
  const front = mod.sharedVideo();
  mod.prepareStandby("/b.mp4", "/a.mp4");

  // Act
  mod.prepareStandby("/c.mp4", "/b.mp4");

  // Assert: B はまだ裏にあり、出すときに入れ替わる
  expect(mod.claimVideo("/b.mp4")).not.toBe(front);
});
