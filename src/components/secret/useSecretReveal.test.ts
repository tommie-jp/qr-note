import { afterEach, expect, test, vi } from "vitest";
import { revealInto } from "./useSecretReveal";

const mocks = vi.hoisted(() => ({ loadSecret: vi.fn() }));

vi.mock("@/lib/secret/content", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/secret/content")>();
  return { ...actual, loadSecret: mocks.loadSecret };
});

afterEach(() => {
  vi.restoreAllMocks();
});

const setters = () => ({ setContent: vi.fn(), setMedia: vi.fn(), setBlobKinds: vi.fn(), setMarkdown: vi.fn() });
const image = { mime: "image/png", bytes: new Uint8Array([1, 2, 3]) };

test("開けた中身を出して、作った Blob URL を控える", async () => {
  mocks.loadSecret.mockResolvedValue(image);
  const store = { blobUrls: { current: [] as string[] }, generation: { current: 0 } };
  const set = setters();

  await revealInto("name", true, store, set);

  expect(set.setContent).toHaveBeenCalledWith(image);
  expect(set.setMedia).toHaveBeenCalledOnce();
  expect(store.blobUrls.current).toHaveLength(1);
});

// 読み込み中に隠す・施錠・部品が外れると世代が進む。後から届いた中身は出さず、残さない
test("読み込みの間に隠されたら、中身を出さず Blob URL も残さない", async () => {
  const store = { blobUrls: { current: [] as string[] }, generation: { current: 0 } };
  mocks.loadSecret.mockImplementation(async () => {
    store.generation.current += 1;
    return image;
  });
  const create = vi.spyOn(URL, "createObjectURL");
  const set = setters();

  await revealInto("name", true, store, set);

  expect(set.setContent).not.toHaveBeenCalled();
  expect(set.setMedia).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  expect(store.blobUrls.current).toEqual([]);
});

test("断片の中の画像を読んでいる間に隠されたら、作った Blob URL を解放する", async () => {
  const nested = "0193f2c4-1111-7222-8333-944445555666";
  const store = { blobUrls: { current: [] as string[] }, generation: { current: 0 } };
  mocks.loadSecret.mockImplementation(async (name: string) => {
    if (name !== nested) {
      return { mime: "text/markdown", bytes: new TextEncoder().encode(`![写真](/api/secrets/${nested})`) };
    }
    store.generation.current += 1;
    return image;
  });
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const set = setters();

  await revealInto("name", true, store, set);

  expect(set.setMarkdown).not.toHaveBeenCalled();
  expect(revoke).toHaveBeenCalledOnce();
  expect(store.blobUrls.current).toEqual([]);
});
