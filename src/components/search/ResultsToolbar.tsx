"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { refreshRouter } from "@/lib/client/navigation";
import { startTransition, useCallback, useState } from "react";
import { SelectIcon, SlideshowIcon, TrashIcon } from "@/components/icons";
import { perfMarkImmediate, perfNow, perfStart } from "@/lib/perf/perfClient";
import { switchViewMode } from "@/components/search/switchViewMode";
import { useImageViewer } from "@/components/imageviewer/ImageViewerProvider";
import { useSelectMode } from "@/components/search/SelectModeProvider";
import { SlotIcon } from "@/components/bottombar/SlotIcon";
import { SortSlot } from "@/components/bottombar/SortSlot";
import { INLINE_SLOT_CLASS, SLOT_LABEL_CLASS } from "@/components/ui";
import { ViewSlot } from "@/components/bottombar/ViewSlot";
import { SEARCH_SORT_SPEC } from "@/lib/prefs/sortDirection";
import { SORT_COOKIE } from "@/lib/prefs/sortMode";
import { parseViewMode, VIEW_MODE_COOKIE } from "@/lib/prefs/viewMode";
import type { ListDisplay } from "@/lib/prefs/listDisplay";
import type { Sort } from "@/lib/validation";
import { buildSearchUrl } from "@/lib/search/url";
import { setLikedFirst, useLikedFirst } from "@/lib/client/likedFirst";
import type { BarSlotToggle } from "@/components/bottombar/BarSlot";
import { LIST_HIDDEN, listHiddenQuery } from "@/modules/listScope";
import { RESULT_VIEWS } from "@/modules/registry";

// cookie を書くサーバーアクション。db.ts を巻き込まないよう prop で受ける
// (BottomActionBar と同じ理由)
type SlotAction = (formData: FormData) => void | Promise<void>;

interface ResultsToolbarProps {
  query: string;
  sort: Sort;
  display: ListDisplay;
  viewAction: SlotAction;
  sortAction: SlotAction;
  // 「スライドショー」を出すか (docs/117 §1)。画像表示で、一覧に画像が
  // あるときだけ立てる — 押しても何も起きない釦を置かない
  slideshow?: boolean;
  // ゴミ箱の件数。0 ならゴミ箱へのリンクを出さない
  trashCount?: number;
  // 一覧から外している予定のうち、検索式に当たる件数 (docs/132)。0 なら出さない
  hiddenCount?: number;
}

// 検索結果の見出し行 (件数の右) に並べる操作 (docs/86 §4-11)。
//
// **帯は 1 行で、収まらない分は帯の中だけ横へ送る** (docs/86 §4-33)。
// 並びは ? / カレンダー / 表示 / 並び順 (種別・向き) / 選択 / ゴミ箱 / スライドショー。
// 出たり消えたりする物 (ゴミ箱は件数 0 で、スライドショーは画像表示だけ) を
// 末尾に寄せて、出入りで他の釦の位置が動かないようにしてある。
//
// 表示・並び順・選択は**一覧に効く操作**なので、一覧の頭に置く。
// 画面下端のバーに置いていた頃は、3 ペインだとバーが画面の一番下 =
// ノートのペインの下にあり、どのペインに効くのか判らなかった。
// バーに残るのはスキャンと画像検索 — どちらも一覧とは無関係に押せる入口。
//
// 中身は下部バーとまったく同じ部品 (ViewSlot / SortSlot) の variant 違い。
// 循環・長押しメニュー・JS 無効での送信は BarSlot 側に置いたまま共有する。
export function ResultsToolbar({
  query,
  sort,
  display,
  viewAction,
  sortAction,
  slideshow = false,
  ...counts
}: ResultsToolbarProps) {
  const { selectMode, enter, exit } = useSelectMode();
  // provider の外 (オフライン一覧など) では出さない
  const viewer = useImageViewer();
  const { openMenu, closeMenu, openView, openSort } = useSlotMenus();
  // display は親 (SearchResultsClient) が送った先を重ねた後の値。**ここで
  // useShownViewMode を重ねない** — 送った先を「サーバの値」として渡すことに
  // なり、保存の返事が来た瞬間に「サーバが追いついた」と誤判定して送った先を
  // 捨てていた。一覧が一瞬もとの表示に戻り (チラつき)、ノートを開いた 2 ペインでは
  // refresh を遅らせているので戻ったままになった (docs/123 §12-10)
  const { onViewSubmit, onDisplayChange } = useViewModeSubmit(display);

  return (
    <ToolbarStrip>
      {helpLink()}
      {/* モジュールの表示 (カレンダーなど。docs/126 §1-3)。一覧から移るだけで、
          戻るのは表示の側の「一覧」。履歴に積むので「戻る」でも一覧へ戻れる */}
      {!selectMode && moduleViewButtons(query)}
      {/* contents … 拾うための器で、並びには参加しない */}
      <span className="contents" onSubmitCapture={onViewSubmit}>
      <ViewSlot
        display={display}
        action={viewAction}
        onDisplayChange={onDisplayChange}
        open={openMenu === "view"}
        onOpen={openView}
        onClose={closeMenu}
        variant="inline"
      />
      </span>
      <SearchSortSlot
        query={query}
        sort={sort}
        action={sortAction}
        open={openMenu === "sort"}
        onOpen={openSort}
        onClose={closeMenu}
      />
      {selectModeButton(selectMode, selectMode ? exit : enter)}
      {tailLinks(query, sort, counts)}
      {/* 選択中は出さない (一覧のどこを押しても選択にする流儀。docs/116 §1) */}
      {slideshow && viewer !== null && !selectMode && slideshowButton(viewer.startSlideshow)}
    </ToolbarStrip>
  );
}

// 横送りの窓。書き方はヘッダーの帯 (AppHeader) と同じ:
// overscroll-x-contain … 端まで送った勢いがブラウザの「戻る」に化けない。
// [scrollbar-width:none] … 帯の下にバーを出す場所が無い。右端で釦が
//   切れていること自体が「まだある」の合図になる。
// grow + min-w-0 … 件数の残りを全部もらい、足りなければ窓ごと縮んで送る。
// 長押しメニューは body へ portal するので、この窓では切り取られない。
// 送ると釦とメニューがずれるが、SlotMenu がスクロールで閉じる
function ToolbarStrip({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 grow overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
      {/* ml-auto … 収まるときは右寄せ (件数は左、操作は右)。溢れると 0 に
          なり、左端から送れる (justify-end だと左にはみ出した分へ届かない)。
          shrink-0 … 縮めずに溢れさせる。縮むと送る必要のない形に潰れる */}
      <span className="ml-auto flex shrink-0 items-center gap-1">{children}</span>
    </div>
  );
}

// 検索の書き方の説明へ
function helpLink() {
  return (
    <Link
      href="/docs/search"
      aria-label="検索ヘルプ"
      title="検索ヘルプ"
      className="rounded-full border border-blue-300 px-1.5 text-xs leading-4 text-blue-600"
    >
      ?
    </Link>
  );
}

// ゴミ箱の一覧へ
function trashLink(trashCount: number) {
  return (
    <Link
      href="/trash"
      transitionTypes={["nav-forward"]}
      aria-label={`ゴミ箱 (${trashCount} 件)`}
      title="ゴミ箱"
      className="inline-flex items-center gap-0.5 self-center px-1 text-xs text-blue-600"
    >
      <TrashIcon small />({trashCount})
    </Link>
  );
}

// 一覧から外している分 (予定) だけの一覧へ (docs/132)。
//
// 一覧は予定を黙って外すので、**外した数をここに出す** — 無いと「検索したのに
// 出ない」に気づく手がかりが無い。ゴミ箱と同じく、0 件なら出さず末尾に置く
// (出入りで他の釦が動かない)。押した先は `#予定 (式)` の一覧で、検索窓に
// その式が入る (式が #予定 に触れていれば外さない、という約束がそのまま見える)
function hiddenLink(query: string, sort: Sort, hiddenCount: number) {
  const hiddenQuery = listHiddenQuery(query);
  if (hiddenQuery === null) {
    return null;
  }
  const label = `${LIST_HIDDEN.label} ${hiddenCount} 件は一覧から外しています。押すと${LIST_HIDDEN.label}だけを表示`;
  return (
    <Link
      href={buildSearchUrl(hiddenQuery, 1, sort)}
      aria-label={label}
      title={label}
      className="inline-flex items-center self-center px-1 text-xs whitespace-nowrap text-blue-600"
    >
      {LIST_HIDDEN.label}({hiddenCount})
    </Link>
  );
}

// 件数が 0 なら出ない 2 つ (ゴミ箱・外している予定)
function tailLinks(
  query: string,
  sort: Sort,
  { trashCount = 0, hiddenCount = 0 }: Pick<ResultsToolbarProps, "trashCount" | "hiddenCount">,
) {
  return (
    <>
      {trashCount > 0 && trashLink(trashCount)}
      {hiddenCount > 0 && hiddenLink(query, sort, hiddenCount)}
    </>
  );
}

// 長押しで開いているメニュー。1 つの state で持つので二枚同時には開かない
// (下部バーと同じ作り)
function useSlotMenus() {
  const [openMenu, setOpenMenu] = useState<"view" | "sort" | null>(null);
  const closeMenu = useCallback(() => setOpenMenu(null), []);
  const openView = useCallback(() => setOpenMenu("view"), []);
  const openSort = useCallback(() => setOpenMenu("sort"), []);
  return { openMenu, closeMenu, openView, openSort };
}

// 検索一覧の並び順の釦。メニューの下段に「いいねを上に」を持つ (docs/136 §2)
function SearchSortSlot({
  query,
  sort,
  action,
  open,
  onOpen,
  onClose,
}: {
  query: string;
  sort: Sort;
  action: SlotAction;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const toggles = useSortToggles();
  return (
    <SortSlot
      spec={SEARCH_SORT_SPEC}
      sort={sort}
      action={action}
      cookieName={SORT_COOKIE}
      // 検索語は hidden で持ち回す (並び替えで検索語が消えては困る)
      hidden={<input type="hidden" name="q" value={query} />}
      open={open}
      onOpen={onOpen}
      onClose={onClose}
      variant="inline"
      toggles={toggles}
    />
  );
}

// 並び順のメニューの下段 (docs/136 §2)。「いいねを上に」は並びの種別・向きとは
// 独立に掛かる入れ切りで、cookie に覚える (lib/client/likedFirst.ts)。
// 保存に失敗したらチェックは元へ戻る。握りつぶさず記録にも残す
function useSortToggles(): BarSlotToggle[] {
  const likedFirst = useLikedFirst();
  return [
    {
      key: "likedFirst",
      label: "いいねを上に",
      checked: likedFirst,
      onToggle: () => {
        setLikedFirst(!likedFirst).catch((error: unknown) => {
          console.warn("「いいねを上に」を保存できませんでした", error);
        });
      },
    },
  ];
}

// 表示モードの釦 (循環の釦かメニューの行) の submit を拾って、押した瞬間に切り替える。
// 項目のチェック (onDisplayChange) も同じ流れで切り替える
function useViewModeSubmit(shown: ListDisplay) {
  // 表示モードは押した瞬間に一覧を描き替える (docs/118 §10 案 B)。送った先を
  // store に置き (一覧と釦が同じ値を読む)、cookie の保存と足りない材料の補充は
  // switchViewMode が後ろで進める。本番では Server Action の往復 (150〜270ms)
  // を待ってから一覧が変わっていた (§0-11)
  const router = useRouter();

  // 釦 (循環の釦かメニューの行) の submit を外側で拾い、Server Action を止めて
  // 切り替える。**form の action は素の Server Action のまま残す** — JS が
  // 動かないときはネイティブの送信でそちらが受ける (CycleSlot の注)。
  // React は通常のイベントの後で defaultPrevented を見て、立っていれば
  // action を呼ばない。送った値は submit を起こした釦の value にある
  const onViewSubmit = useCallback(
    (event: React.FormEvent<HTMLSpanElement>) => {
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      if (!(submitter instanceof HTMLButtonElement) || submitter.name !== VIEW_MODE_COOKIE) {
        return;
      }
      event.preventDefault();
      const next = parseViewMode(submitter.value);
      perfStart("表示", "/", undefined, [["切替", `${shown.view}→${next}`]]);
      void switchViewMode({ view: next, fields: shown.fields }, () => {
        startTransition(() => refreshRouter(router));
      });
      // 押してから新しいモードが画面に出るまで (2 フレーム目 = 描き替えの後の描画)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => perfMarkImmediate("表示", perfNow())),
      );
    },
    [shown, router],
  );
  const onDisplayChange = useCallback(
    (next: ListDisplay) => {
      void switchViewMode(next, () => {
        startTransition(() => refreshRouter(router));
      });
    },
    [router],
  );
  return { onViewSubmit, onDisplayChange };
}

// 一覧の先頭の画像から全画面で流す
function slideshowButton(startSlideshow: () => boolean) {
  return (
    <button
      type="button"
      onClick={() => startSlideshow()}
      aria-label="スライドショー"
      title="スライドショー"
      className={`${INLINE_SLOT_CLASS} text-gray-700`}
    >
      <SlotIcon color="text-indigo-600">
        <SlideshowIcon />
      </SlotIcon>
      <span className={SLOT_LABEL_CLASS}>スライドショー</span>
    </button>
  );
}

// モジュールの表示へ移る釦 (カレンダーなど)
function moduleViewButtons(query: string) {
  return RESULT_VIEWS.map((resultView) => (
    <button
      key={resultView.id}
      type="button"
      onClick={() => window.history.pushState(null, "", resultView.enterHref(query))}
      aria-label={resultView.label}
      title={resultView.label}
      className={`${INLINE_SLOT_CLASS} text-gray-700`}
    >
      <SlotIcon color="text-rose-600">{resultView.icon}</SlotIcon>
      <span className={SLOT_LABEL_CLASS}>{resultView.label}</span>
    </button>
  ));
}

// 一括タグ付け・ゴミ箱行きのための選択モードの切り替え。一覧側 (ItemList) と
// 状態を共有するので context 経由で切り替える
function selectModeButton(selectMode: boolean, onClick: () => void) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selectMode}
      className={`${INLINE_SLOT_CLASS} ${
        selectMode ? "bg-blue-600 text-white" : "text-gray-700"
      }`}
    >
      {/* 選択中はスロットごと反転する。色を足さず親の text-white を
          継がせる (blue のまま置くと青地に青で沈む) */}
      <SlotIcon color={selectMode ? "" : "text-blue-600"}>
        <SelectIcon />
      </SlotIcon>
      {/* 狭いペインでは「選」まで削る (表示・並び順と同じ。ui.ts の
          SLOT_LABEL_CLASS)。読み上げは aria-pressed 付きのボタン名が
          そのまま残るので、削っても意味は失われない */}
      <span className={SLOT_LABEL_CLASS}>選択</span>
    </button>
  );
}
